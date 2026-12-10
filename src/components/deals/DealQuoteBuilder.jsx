import React, { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { fetchTallyConnectionStatus, fetchBusyConnectionStatus } from '../../store/dealsSlice'
import {
    checkGodownAvailability,
    computeLineItemAmounts,
    computeGstSplit,
} from '../../utils/tallyGstUtils'
import { checkMaterialCenterAvailability } from '../../utils/busyGstUtils'
import { T } from '../../constants/theme'
import TallyConnectionBadge from './TallyConnectionBadge'
import BusyConnectionBadge from './BusyConnectionBadge'
import DealDocumentPreviewModal from './DealDocumentPreviewModal'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'

/**
 * DealQuoteBuilder
 * Interactive Deal Line Items & Quote Builder supporting multi-ERP (TallyPrime & BUSY ERP):
 * - Live catalog & stock availability (Godowns for Tally, Material Centers for BUSY)
 * - Shortfall warnings when requestedQty > availableStock
 * - Real-time line item calculations (Gross, Discount, Taxable)
 * - Section 170 Indian GST splitting (Intrastate CGST/SGST vs Interstate IGST)
 * - Integer net payable round-off calculation
 * - Dynamic column headers ("Material Center / Store" vs "Godown / Warehouse")
 * - Atomic persistence to backend
 * 
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function DealQuoteBuilder({ deal, onQuoteSaved, onDealUpdated, canEdit = true }) {
    const dispatch = useDispatch()
    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const pdfUnlocked = isFeatureUnlockedStrict(entitlements, 'pdfReports', role)
    const companyId = useSelector(state => state.auth?.companyId || localStorage.getItem('companyId') || '')
    const tallyConnection = useSelector(state => state.deals?.tallyConnection || {})
    const busyConnection = useSelector(state => state.deals?.busyConnection || {})

    // Active ERP state: 'NONE' | 'TALLY_PRIME' | 'BUSY_ERP'
    const [activeErp, setActiveErp] = useState(() => {
        if (deal?.activeErp) return String(deal.activeErp).toUpperCase()
        if (deal?.erpProvider) return String(deal.erpProvider).toUpperCase()
        if (deal?.busySyncStatus && deal.busySyncStatus !== 'NONE') return 'BUSY_ERP'
        return 'TALLY_PRIME'
    })

    const isBusy = activeErp === 'BUSY_ERP'
    const isTally = activeErp === 'TALLY_PRIME'
    const isNone = activeErp === 'NONE'

    const isConnected = isBusy
        ? Boolean(busyConnection.isConnected)
        : (isTally ? Boolean(tallyConnection.isConnected) : true)

    const erpLabel = isBusy ? 'BUSY ERP' : (isTally ? 'TallyPrime' : 'CRM')
    const locationHeader = isBusy ? 'Material Center / Store' : 'Godown / Warehouse'
    const defaultLocation = isBusy ? 'Main Store' : 'Main Location'

    const [offlineModeChoice, setOfflineModeChoice] = useState('cached') // 'cached' | 'wait'
    const [liveBanner, setLiveBanner] = useState(null)
    const [prevConnected, setPrevConnected] = useState(isConnected)

    const [lineItems, setLineItems] = useState([])
    const [inventory, setInventory] = useState([])
    const [locations, setLocations] = useState([])
    const [sellerGstin, setSellerGstin] = useState('')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [errorMsg, setErrorMsg] = useState(null)
    const [successMsg, setSuccessMsg] = useState(null)
    const [docModal, setDocModal] = useState({ isOpen: false, docType: 'QUOTE', initialTab: 'preview' })
    const [convertingSo, setConvertingSo] = useState(false)

    // Fetch tenant-scoped active ERP
    useEffect(() => {
        let mounted = true
        if (!companyId || !erpUnlocked) return

        busyAPI.getActiveErp(companyId).then(res => {
            if (mounted && res?.data?.activeErp) {
                setActiveErp(res.data.activeErp.toUpperCase())
            }
        }).catch(() => {})

        const handleErpChanged = (e) => {
            if (e.detail?.activeErp) {
                setActiveErp(e.detail.activeErp.toUpperCase())
            }
        }
        window.addEventListener('crm-erp-changed', handleErpChanged)

        return () => {
            mounted = false
            window.removeEventListener('crm-erp-changed', handleErpChanged)
        }
    }, [companyId, erpUnlocked])

    const handleRefreshLiveInventory = async () => {
        if (!erpUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        setRefreshing(true)
        try {
            if (isBusy) {
                dispatch(fetchBusyConnectionStatus(true))
                const [invRes, mcRes] = await Promise.allSettled([
                    busyAPI.getItems({ size: 100 }),
                    busyAPI.getMaterialCenters(),
                ])
                if (invRes.status === 'fulfilled') {
                    const invList = invRes.value?.data || invRes.value || []
                    setInventory((Array.isArray(invList) ? invList : []).map(inv => ({
                        ...inv,
                        itemName: inv.itemName || inv.busyItemName || inv.name || '',
                    })))
                }
                if (mcRes.status === 'fulfilled') {
                    const mcList = mcRes.value?.data || mcRes.value || []
                    setLocations(Array.isArray(mcList) ? mcList : [])
                }
                setLiveBanner('🟢 Live BUSY catalog and Material Center stock refreshed!')
            } else {
                dispatch(fetchTallyConnectionStatus(true))
                const [invRes, godownsRes] = await Promise.allSettled([
                    tallyAPI.getInventory({ size: 100 }),
                    tallyAPI.getGodowns(),
                ])
                if (invRes.status === 'fulfilled') {
                    const invList = invRes.value?.data || invRes.value || []
                    setInventory((Array.isArray(invList) ? invList : []).map(inv => ({
                        ...inv,
                        itemName: inv.itemName || inv.tallyItemName || '',
                    })))
                }
                if (godownsRes.status === 'fulfilled') {
                    const gList = godownsRes.value?.data || godownsRes.value || []
                    setLocations(Array.isArray(gList) ? gList : [])
                }
                setLiveBanner('🟢 Live Tally catalog and warehouse stock refreshed!')
            }
            setTimeout(() => setLiveBanner(null), 4000)
        } catch (err) {
            console.error('Failed to refresh inventory:', err)
        } finally {
            setRefreshing(false)
        }
    }

    // Auto-refresh when ERP reconnects
    useEffect(() => {
        if (!erpUnlocked) return
        if (!prevConnected && isConnected) {
            setLiveBanner(`🟢 ${erpLabel} is now Online! Live stock and inventory loaded.`)
            const timer = setTimeout(() => setLiveBanner(null), 5000)

            if (isBusy) {
                Promise.allSettled([
                    busyAPI.getItems({ size: 100 }),
                    busyAPI.getMaterialCenters(),
                ]).then(([invRes, mcRes]) => {
                    if (invRes.status === 'fulfilled') {
                        const invList = invRes.value?.data || invRes.value || []
                        setInventory((Array.isArray(invList) ? invList : []).map(inv => ({
                            ...inv,
                            itemName: inv.itemName || inv.busyItemName || inv.name || '',
                        })))
                    }
                    if (mcRes.status === 'fulfilled') {
                        const mcList = mcRes.value?.data || mcRes.value || []
                        setLocations(Array.isArray(mcList) ? mcList : [])
                    }
                })
            } else {
                Promise.allSettled([
                    tallyAPI.getInventory({ size: 100 }),
                    tallyAPI.getGodowns(),
                ]).then(([invRes, godownsRes]) => {
                    if (invRes.status === 'fulfilled') {
                        const invList = invRes.value?.data || invRes.value || []
                        setInventory((Array.isArray(invList) ? invList : []).map(inv => ({
                            ...inv,
                            itemName: inv.itemName || inv.tallyItemName || '',
                        })))
                    }
                    if (godownsRes.status === 'fulfilled') {
                        const gList = godownsRes.value?.data || godownsRes.value || []
                        setLocations(Array.isArray(gList) ? gList : [])
                    }
                })
            }
            return () => clearTimeout(timer)
        }
        setPrevConnected(isConnected)
    }, [isConnected, prevConnected, isBusy, erpLabel, erpUnlocked])

    // Load initial data (always load saved quote line items; load ERP catalog/locations only if erpSync is licensed)
    useEffect(() => {
        let isMounted = true

        const loadData = async () => {
            if (!deal?.id) return
            setLoading(true)
            setErrorMsg(null)

            try {
                const api = isBusy ? busyAPI : tallyAPI

                const [itemsRes, invRes, locsRes, configRes] = await Promise.allSettled([
                    api.getDealLineItems(deal.id),
                    erpUnlocked ? (isBusy ? busyAPI.getItems({ size: 100 }) : tallyAPI.getInventory({ size: 100 })) : Promise.resolve({ data: [] }),
                    erpUnlocked ? (isBusy ? busyAPI.getMaterialCenters() : tallyAPI.getGodowns()) : Promise.resolve({ data: [] }),
                    erpUnlocked ? api.getConfig() : Promise.resolve({ data: {} }),
                ])

                if (!isMounted) return

                if (itemsRes.status === 'fulfilled') {
                    const loadedItems = itemsRes.value?.data || itemsRes.value || []
                    setLineItems(
                        Array.isArray(loadedItems) && loadedItems.length > 0
                            ? loadedItems.map(item => ({
                                  id: item.id || `item-${Date.now()}-${Math.random()}`,
                                  itemName: item.itemName || item.busyItemName || item.tallyItemName || item.productName || '',
                                  partNumber: item.partNumber || item.itemCode || item.sku || '',
                                  godownName: item.godownName || defaultLocation,
                                  quantity: Number(item.quantity) || 1,
                                  rate: Number(item.rate ?? item.unitPrice ?? 0),
                                  discountPercent: Number(item.discountPercent) || 0,
                                  taxRate: Number(item.taxRate ?? item.gstRate ?? 18.0),
                              }))
                            : []
                    )
                }

                if (invRes.status === 'fulfilled') {
                    const invList = invRes.value?.data || invRes.value || []
                    const normalized = (Array.isArray(invList) ? invList : []).map(inv => ({
                        ...inv,
                        itemName: inv.itemName || inv.busyItemName || inv.tallyItemName || inv.name || '',
                    }))
                    setInventory(normalized)
                }

                if (locsRes.status === 'fulfilled') {
                    const lList = locsRes.value?.data || locsRes.value || []
                    setLocations(Array.isArray(lList) ? lList : [])
                }

                if (configRes.status === 'fulfilled') {
                    const cfg = configRes.value?.data || configRes.value || {}
                    setSellerGstin(cfg.companyGstin || '')
                }
            } catch (err) {
                console.error('Failed to load quote builder data:', err)
                if (isMounted) setErrorMsg('Failed to load inventory or quote items.')
            } finally {
                if (isMounted) setLoading(false)
            }
        }

        loadData()

        return () => {
            isMounted = false
        }
    }, [deal?.id, isBusy, defaultLocation, erpUnlocked])

    // Line items mutations
    const handleAddItem = (preset = null) => {
        const defaultItem = preset || inventory[0]
        const defaultName = defaultItem?.itemName || defaultItem?.busyItemName || defaultItem?.tallyItemName || ''
        const defaultLocName = (typeof locations[0] === 'string' ? locations[0] : (locations[0]?.centerName || locations[0]?.materialCenterName || locations[0]?.godownName || locations[0]?.name)) || defaultLocation
        const newItem = {
            id: `temp-${Date.now()}-${Math.random()}`,
            itemName: defaultName,
            partNumber: defaultItem?.partNumber || defaultItem?.itemCode || '',
            godownName: defaultLocName,
            quantity: 1,
            rate: (defaultItem?.closingRate != null && Number(defaultItem.closingRate) > 0) ? Number(defaultItem.closingRate) : 0,
            discountPercent: 0,
            taxRate: (defaultItem?.gstRate != null && Number(defaultItem.gstRate) > 0) ? Number(defaultItem.gstRate) : 18.0,
        }
        setLineItems(prev => [...prev, newItem])
    }

    const handleUpdateItem = (id, field, value) => {
        setLineItems(prev =>
            prev.map(item => {
                if (item.id !== id) return item

                // Auto-fill rate, partNumber, taxRate on item selection
                if (field === 'itemName') {
                    const found = inventory.find(inv => (inv.itemName || inv.busyItemName || inv.tallyItemName) === value)
                    return {
                        ...item,
                        itemName: value,
                        partNumber: found?.partNumber || found?.itemCode || item.partNumber || '',
                        rate: (found?.closingRate != null && Number(found.closingRate) > 0) ? Number(found.closingRate) : 0,
                        taxRate: (found?.gstRate != null && Number(found.gstRate) > 0) ? Number(found.gstRate) : 18.0,
                    }
                }

                return {
                    ...item,
                    [field]: field === 'quantity' || field === 'rate' || field === 'discountPercent' || field === 'taxRate'
                        ? (value === '' ? '' : Number(value))
                        : value,
                }
            })
        )
    }

    const handleDeleteItem = (id) => {
        setLineItems(prev => prev.filter(item => item.id !== id))
    }

    // Calculations & aggregation (line-by-line GST prevents mixed-rate drift)
    const buyerGstin = deal?.account?.gstin || ''
    let totalGross = 0
    let totalDiscount = 0
    let totalTaxable = 0
    let totalCgst = 0
    let totalSgst = 0
    let totalIgst = 0
    const distinctRates = new Set()

    const computedRows = lineItems.map(item => {
        const { gross, discount, taxable } = computeLineItemAmounts(
            Number(item.quantity) || 0,
            Number(item.rate) || 0,
            Number(item.discountPercent) || 0
        )

        const lineRate = item.taxRate !== '' && item.taxRate != null ? Number(item.taxRate) : 18.0
        distinctRates.add(lineRate)
        const lineGst = computeGstSplit(sellerGstin, buyerGstin, taxable, lineRate)

        totalGross += gross
        totalDiscount += discount
        totalTaxable += taxable
        totalCgst += lineGst.cgstAmount
        totalSgst += lineGst.sgstAmount
        totalIgst += lineGst.igstAmount

        // Live location stock availability
        const matchedCatalog = inventory.find(inv => (inv.itemName || inv.busyItemName || inv.tallyItemName) === item.itemName)
        let availability = null
        if (matchedCatalog) {
            if (isBusy) {
                availability = checkMaterialCenterAvailability(matchedCatalog, item.godownName, Number(item.quantity) || 0)
            } else {
                availability = checkGodownAvailability(matchedCatalog, item.godownName, Number(item.quantity) || 0)
            }
        }

        return {
            ...item,
            gross,
            discount,
            taxable,
            availability,
        }
    })

    const baseCtx = computeGstSplit(sellerGstin, buyerGstin, 0, 0)
    const totalGst = Math.round((totalCgst + totalSgst + totalIgst) * 100) / 100
    const exactGross = totalTaxable + totalGst
    const netPayableVal = Math.round(exactGross)
    const singleRate = distinctRates.size === 1 ? Array.from(distinctRates)[0] : null
    const gstSplit = {
        sellerState: baseCtx.sellerState,
        buyerState: baseCtx.buyerState,
        isIntrastate: baseCtx.isIntrastate,
        cgstRate: singleRate !== null ? singleRate / 2 : 'Mixed',
        sgstRate: singleRate !== null ? singleRate / 2 : 'Mixed',
        igstRate: singleRate !== null ? singleRate : 'Mixed',
        cgstAmount: Math.round(totalCgst * 100) / 100,
        sgstAmount: Math.round(totalSgst * 100) / 100,
        igstAmount: Math.round(totalIgst * 100) / 100,
        totalGst,
        exactGross,
        roundOff: Math.round((netPayableVal - exactGross) * 100) / 100,
        netPayable: netPayableVal,
    }

    const handleSaveQuote = async () => {
        if (!deal?.id) return

        // Pre-flight client validations
        if (lineItems.length === 0) {
            setErrorMsg('Please add at least one line item to the quote.')
            return
        }

        const missingName = lineItems.some(i => !i.itemName || !i.itemName.trim())
        if (missingName) {
            setErrorMsg('All line items must have a product / stock item selected or entered.')
            return
        }

        const invalidQty = lineItems.some(i => !i.quantity || Number(i.quantity) <= 0)
        if (invalidQty) {
            setErrorMsg('Quantity must be greater than zero for all items.')
            return
        }

        const invalidRate = lineItems.some(i => i.rate === '' || Number(i.rate) < 0)
        if (invalidRate) {
            setErrorMsg('Rate cannot be negative.')
            return
        }

        setSaving(true)
        setErrorMsg(null)
        setSuccessMsg(null)

        try {
            const apiPayload = lineItems.map(item => ({
                itemName: item.itemName.trim(),
                tallyItemName: item.itemName.trim(),
                busyItemName: item.itemName.trim(),
                partNumber: item.partNumber || '',
                godownName: item.godownName || defaultLocation,
                quantity: Number(item.quantity) || 1,
                unitPrice: Number(item.rate) || 0,
                rate: Number(item.rate) || 0,
                discountPercent: Number(item.discountPercent) || 0,
                gstRate: Number(item.taxRate) || 18.0,
                taxRate: Number(item.taxRate) || 18.0,
            }))

            const api = isBusy ? busyAPI : tallyAPI
            const res = await api.setDealLineItems(deal.id, apiPayload)
            const savedData = res?.data || res || {}
            setSuccessMsg(`Quote successfully saved and synchronized with Deal (${erpLabel})!`)

            if (onQuoteSaved) {
                onQuoteSaved(savedData, gstSplit.netPayable)
            }
            try {
                window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal.id, items: apiPayload } }))
            } catch (_) {}
        } catch (err) {
            console.error('Failed to save quote:', err)
            const backendMsg = err?.response?.data?.message || err?.response?.data?.error
            const fieldErrors = err?.response?.data?.fields ? Object.values(err.response.data.fields).join(', ') : null
            setErrorMsg(fieldErrors || backendMsg || err?.message || 'Failed to save quote items.')
        } finally {
            setSaving(false)
        }
    }

    const openQuoteModal = async (initialTab = 'preview') => {
        if (!pdfUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'PDF & Excel Reports')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        if (lineItems.length === 0) {
            setErrorMsg('Please add and save at least one line item before previewing or sending.')
            return
        }
        setDocModal({ isOpen: true, docType: 'QUOTE', initialTab })
    }

    const handleConvertToSalesOrder = async () => {
        if (!erpUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        if (lineItems.length === 0) {
            setErrorMsg('Please save at least one line item first.')
            return
        }
        setConvertingSo(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            const api = isBusy ? busyAPI : tallyAPI
            await api.createSalesOrder(deal.id)
            setSuccessMsg(`Sales Order enqueued for ${erpLabel}! Track progress on Deal Overview.`)
            if (onDealUpdated) onDealUpdated()
        } catch (err) {
            setErrorMsg(err?.userMessage || err?.response?.data?.message || err?.message || 'Failed to convert quote to Sales Order')
        } finally {
            setConvertingSo(false)
        }
    }

    if (loading) {
        return (
            <div className="p-8 text-center text-sm" style={{ color: T.textMuted }}>
                <span className="material-symbols-outlined text-[28px] animate-spin block mb-2" style={{ color: T.primary }}>
                    sync
                </span>
                Loading {erpLabel} catalog and quote line items...
            </div>
        )
    }

    return (
        <div className="p-6 flex flex-col gap-6" style={{ color: T.textPrimary }}>
            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b" style={{ borderColor: T.borderSubtle }}>
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-base font-black" style={{ color: T.textPrimary }}>Manufacturing Deal Quote Builder</h3>
                        {isBusy ? <BusyConnectionBadge /> : (isTally ? <TallyConnectionBadge /> : null)}
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                        Configure itemized finished goods, select {locationHeader} with live stock, and calculate Indian GST.
                    </p>
                </div>
                {canEdit && (
                    <div className="flex items-center gap-2">
                        {!isNone && (
                            <button
                                type="button"
                                onClick={handleRefreshLiveInventory}
                                disabled={refreshing}
                                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer"
                                style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                title={`Fetch latest stock and rates directly from ${erpLabel}`}
                            >
                                <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>sync</span>
                                <span>{refreshing ? 'Syncing...' : `Sync Live ${isBusy ? 'BUSY' : 'Tally'}`}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => handleAddItem()}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer"
                            style={{ background: T.primary }}
                            onMouseEnter={e => e.currentTarget.style.background = T.primaryHover}
                            onMouseLeave={e => e.currentTarget.style.background = T.primary}
                        >
                            <span className="material-symbols-outlined text-[16px]">add</span>
                            Add Line Item
                        </button>
                    </div>
                )}
            </div>

            {/* Live Reconnected Banner */}
            {liveBanner && (
                <div
                    className="p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition"
                    style={{
                        background: 'rgba(16, 185, 129, 0.12)',
                        borderColor: 'rgba(16, 185, 129, 0.35)',
                        color: '#10b981',
                    }}
                >
                    <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px]">verified</span>
                        <span>{liveBanner}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setLiveBanner(null)}
                        className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Offline Mode Banner & Choices */}
            {!isConnected && !isNone && (
                <div
                    className="rounded-2xl border p-4 flex flex-col gap-3 transition"
                    style={{
                        background: 'rgba(245, 158, 11, 0.08)',
                        borderColor: 'rgba(245, 158, 11, 0.3)',
                    }}
                >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                            <div
                                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                                style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}
                            >
                                <span className="material-symbols-outlined text-[20px]">cloud_off</span>
                            </div>
                            <div>
                                <h4 className="text-xs font-black uppercase tracking-wider flex items-center gap-2" style={{ color: '#f59e0b' }}>
                                    <span>{erpLabel} is Offline</span>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-400">
                                        Choose Mode
                                    </span>
                                </h4>
                                <p className="text-xs mt-0.5" style={{ color: T.textSecondary }}>
                                    Real-time stock reservation is unavailable. Choose how you want to build this quote:
                                </p>
                            </div>
                        </div>

                        {/* Two Options Toggle */}
                        <div
                            className="inline-flex items-center gap-1 p-1 rounded-xl self-start md:self-auto"
                            style={{ background: T.surfaceRaised, border: `1px solid ${T.borderSubtle}` }}
                        >
                            <button
                                type="button"
                                onClick={() => setOfflineModeChoice('cached')}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                                style={{
                                    background: offlineModeChoice === 'cached' ? '#f59e0b' : 'transparent',
                                    color: offlineModeChoice === 'cached' ? '#000' : T.textPrimary,
                                }}
                            >
                                <span className="material-symbols-outlined text-[15px]">inventory_2</span>
                                Use Saved DB Data
                            </button>
                            <button
                                type="button"
                                onClick={() => setOfflineModeChoice('wait')}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                                style={{
                                    background: offlineModeChoice === 'wait' ? T.primary : 'transparent',
                                    color: offlineModeChoice === 'wait' ? '#fff' : T.textPrimary,
                                }}
                            >
                                <span className="material-symbols-outlined text-[15px]">sync</span>
                                Wait for Live {isBusy ? 'BUSY' : 'Tally'}
                            </button>
                        </div>
                    </div>

                    {offlineModeChoice === 'cached' && (
                        <div
                            className="text-[11px] flex items-center gap-2 pt-2 border-t"
                            style={{ borderColor: 'rgba(245, 158, 11, 0.2)', color: T.textSecondary }}
                        >
                            <span className="material-symbols-outlined text-[15px] text-amber-400">info</span>
                            <span>
                                Showing items saved in CRM database. Stock levels are marked as <strong className="text-amber-400">Cached / Unverified</strong>. When {erpLabel} reconnects, live verification will automatically resume.
                            </span>
                        </div>
                    )}
                </div>
            )}

            {/* Banners */}
            {errorMsg && (
                <div className="p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                    <span className="material-symbols-outlined text-[18px]">error</span>
                    <span>{errorMsg}</span>
                </div>
            )}
            {successMsg && (
                <div className="p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2" style={{ background: T.successDim, borderColor: T.success + '40', color: T.success }}>
                    <span className="material-symbols-outlined text-[18px]">check_circle</span>
                    <span>{successMsg}</span>
                </div>
            )}

            {!isConnected && !isNone && offlineModeChoice === 'wait' ? (
                <div
                    className="p-12 text-center rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-4 transition"
                    style={{ background: T.surfaceRaised, borderColor: T.border }}
                >
                    <div
                        className="w-14 h-14 rounded-full flex items-center justify-center"
                        style={{ background: 'rgba(59, 130, 246, 0.15)', color: T.primary }}
                    >
                        <span className="material-symbols-outlined text-[30px] animate-pulse">hourglass_top</span>
                    </div>
                    <div className="max-w-md">
                        <h4 className="text-sm font-black" style={{ color: T.textPrimary }}>
                            Waiting for {erpLabel} to Connect...
                        </h4>
                        <p className="text-xs mt-1 leading-relaxed" style={{ color: T.textMuted }}>
                            Please start <strong>{erpLabel}</strong> and ensure your bridge daemon is running on {isBusy ? 'Port 981' : 'Port 9000'}.
                            Live inventory, {locationHeader.toLowerCase()} stock, and accurate rates will automatically display once connected.
                        </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => {
                                if (isBusy) dispatch(fetchBusyConnectionStatus(true))
                                else dispatch(fetchTallyConnectionStatus(true))
                            }}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer"
                            style={{ background: T.primary }}
                        >
                            <span className="material-symbols-outlined text-[16px]">refresh</span>
                            Check Connection Now
                        </button>
                        <button
                            type="button"
                            onClick={() => setOfflineModeChoice('cached')}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        >
                            <span className="material-symbols-outlined text-[16px]">inventory_2</span>
                            Use Saved DB Data Instead
                        </button>
                    </div>
                </div>
            ) : (
                <>
                {/* Line Items Table */}
                {lineItems.length === 0 ? (
                    <div className="p-12 text-center rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-3" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                        <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ background: T.primaryDim, color: T.primary }}>
                            <span className="material-symbols-outlined text-[24px]">inventory_2</span>
                        </div>
                        <p className="text-sm font-bold" style={{ color: T.textPrimary }}>No products added to this quote yet</p>
                        <p className="text-xs max-w-sm" style={{ color: T.textMuted }}>
                            Select finished goods from your {erpLabel} catalog to reserve stock and generate Sales Orders.
                        </p>
                        {canEdit && (
                            <button
                                type="button"
                                onClick={() => handleAddItem()}
                                className="px-4 py-2 rounded-xl text-white text-xs font-bold transition cursor-pointer"
                                style={{ background: T.primary }}
                                onMouseEnter={e => e.currentTarget.style.background = T.primaryHover}
                                onMouseLeave={e => e.currentTarget.style.background = T.primary}
                            >
                                + Add First Item
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="overflow-x-auto rounded-xl border" style={{ background: T.surface, borderColor: T.border }}>
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b uppercase tracking-wider text-[10px]" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle, color: T.textMuted }}>
                                    <th className="p-3">Product / Stock Item</th>
                                    <th className="p-3">{locationHeader}</th>
                                    <th className="p-3 w-24">Qty</th>
                                    <th className="p-3 w-28">Rate (₹)</th>
                                    <th className="p-3 w-24">Disc %</th>
                                    <th className="p-3 w-28 text-right">Taxable (₹)</th>
                                    {canEdit && <th className="p-3 w-12 text-center"></th>}
                                </tr>
                            </thead>
                            <tbody>
                                {computedRows.map((row) => (
                                    <tr key={row.id} className="transition" style={{ borderBottom: '1px solid ' + T.borderSubtle, color: T.textPrimary }}>
                                        {/* Product Selector */}
                                        <td className="p-3">
                                            {canEdit ? (
                                                <div className="flex flex-col gap-1">
                                                    {inventory.length > 0 ? (
                                                        <select
                                                            value={row.itemName}
                                                            onChange={e => handleUpdateItem(row.id, 'itemName', e.target.value)}
                                                            className="w-full px-2.5 py-1.5 rounded-lg border font-medium text-xs outline-none"
                                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                        >
                                                            <option value="">-- Select {erpLabel} Product --</option>
                                                            {inventory.map(inv => {
                                                                const name = inv.itemName || inv.busyItemName || inv.tallyItemName
                                                                const bal = inv.closingBalance ?? inv.balance ?? 0
                                                                return (
                                                                    <option key={name} value={name} style={{ background: T.surface, color: T.textPrimary }}>
                                                                        {name} (Stock: {bal} Nos)
                                                                    </option>
                                                                )
                                                            })}
                                                            {row.itemName && !inventory.find(i => (i.itemName || i.busyItemName || i.tallyItemName) === row.itemName) && (
                                                                <option value={row.itemName} style={{ background: T.surface, color: T.textPrimary }}>
                                                                    {row.itemName} (Custom)
                                                                </option>
                                                            )}
                                                        </select>
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            value={row.itemName}
                                                            onChange={e => handleUpdateItem(row.id, 'itemName', e.target.value)}
                                                            placeholder="Enter product / item name..."
                                                            className="w-full px-2.5 py-1.5 rounded-lg border font-medium text-xs outline-none"
                                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                        />
                                                    )}
                                                    {row.partNumber && (
                                                        <span className="text-[10px] font-mono" style={{ color: T.textMuted }}>
                                                            Part: {row.partNumber}
                                                        </span>
                                                    )}
                                                </div>
                                            ) : (
                                                <div>
                                                    <p className="font-bold" style={{ color: T.textPrimary }}>{row.itemName}</p>
                                                    {row.partNumber && (
                                                        <p className="text-[10px] font-mono" style={{ color: T.textMuted }}>
                                                            {row.partNumber}
                                                        </p>
                                                    )}
                                                </div>
                                            )}
                                        </td>

                                        {/* Location (Godown or Material Center) Dropdown & Live Stock Badge */}
                                        <td className="p-3">
                                            <div className="flex flex-col gap-1">
                                                {canEdit ? (
                                                    <select
                                                        value={row.godownName}
                                                        onChange={e => handleUpdateItem(row.id, 'godownName', e.target.value)}
                                                        className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none cursor-pointer"
                                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                    >
                                                        {locations.length > 0 ? (
                                                            locations.map(loc => {
                                                                const name = typeof loc === 'string' ? loc : (loc?.centerName || loc?.materialCenterName || loc?.godownName || loc?.name || '')
                                                                if (!name) return null
                                                                return (
                                                                    <option key={loc.id || name} value={name} style={{ background: T.surface, color: T.textPrimary }}>
                                                                        {name}
                                                                    </option>
                                                                )
                                                            })
                                                        ) : (
                                                            <option value={row.godownName} style={{ background: T.surface, color: T.textPrimary }}>
                                                                {row.godownName || defaultLocation}
                                                            </option>
                                                        )}
                                                    </select>
                                                ) : (
                                                    <span className="font-medium" style={{ color: T.textPrimary }}>{row.godownName}</span>
                                                )}

                                                {/* Stock availability pill */}
                                                {row.availability && (
                                                    <div className="flex items-center gap-1 mt-0.5">
                                                        {isConnected ? (
                                                            row.availability.isAvailable ? (
                                                                <span
                                                                    data-testid="quote-stock-badge"
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border"
                                                                    style={{
                                                                        background: 'rgba(16, 185, 129, 0.12)',
                                                                        borderColor: 'rgba(16, 185, 129, 0.35)',
                                                                        color: '#10b981',
                                                                    }}
                                                                    title={`Verified live from ${erpLabel}`}
                                                                >
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                    Live Stock: {row.availability.availableStock} Nos
                                                                </span>
                                                            ) : (
                                                                <span
                                                                    data-testid="quote-stock-badge"
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border"
                                                                    style={{
                                                                        background: 'rgba(239, 68, 68, 0.12)',
                                                                        borderColor: 'rgba(239, 68, 68, 0.35)',
                                                                        color: '#ef4444',
                                                                    }}
                                                                    title={`Live stock shortfall in ${erpLabel}`}
                                                                >
                                                                    <span className="material-symbols-outlined text-[11px]">warning</span>
                                                                    Live Shortfall: {row.availability.shortfall} Nos (Stock: {row.availability.availableStock})
                                                                </span>
                                                            )
                                                        ) : (
                                                            row.availability.isAvailable ? (
                                                                <span
                                                                    data-testid="quote-stock-badge"
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border"
                                                                    style={{
                                                                        background: 'rgba(245, 158, 11, 0.12)',
                                                                        borderColor: 'rgba(245, 158, 11, 0.35)',
                                                                        color: '#f59e0b',
                                                                    }}
                                                                    title={`Stock level saved from previous sync in CRM database. ${erpLabel} is offline.`}
                                                                >
                                                                    <span className="material-symbols-outlined text-[11px]">history</span>
                                                                    Cached Stock: {row.availability.availableStock} Nos (Offline)
                                                                </span>
                                                            ) : (
                                                                <span
                                                                    data-testid="quote-stock-badge"
                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border"
                                                                    style={{
                                                                        background: 'rgba(245, 158, 11, 0.12)',
                                                                        borderColor: 'rgba(245, 158, 11, 0.35)',
                                                                        color: '#f59e0b',
                                                                    }}
                                                                    title="Saved stock shortfall from previous sync"
                                                                >
                                                                    <span className="material-symbols-outlined text-[11px]">warning</span>
                                                                    Cached Shortfall: {row.availability.shortfall} Nos (Cached: {row.availability.availableStock})
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </td>

                                        {/* Quantity */}
                                        <td className="p-3">
                                            {canEdit ? (
                                                <input
                                                    type="number"
                                                    min="1"
                                                    value={row.quantity}
                                                    onChange={e => handleUpdateItem(row.id, 'quantity', e.target.value)}
                                                    className="w-full px-2 py-1.5 rounded-lg border text-xs font-medium text-right outline-none"
                                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                />
                                            ) : (
                                                <span className="font-semibold">{row.quantity}</span>
                                            )}
                                        </td>

                                        {/* Unit Rate */}
                                        <td className="p-3">
                                            {canEdit ? (
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={row.rate}
                                                    onChange={e => handleUpdateItem(row.id, 'rate', e.target.value)}
                                                    className="w-full px-2 py-1.5 rounded-lg border text-xs font-medium text-right outline-none"
                                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                />
                                            ) : (
                                                <span>₹{row.rate.toFixed(2)}</span>
                                            )}
                                        </td>

                                        {/* Discount % */}
                                        <td className="p-3">
                                            {canEdit ? (
                                                <input
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.1"
                                                    value={row.discountPercent}
                                                    onChange={e => handleUpdateItem(row.id, 'discountPercent', e.target.value)}
                                                    className="w-full px-2 py-1.5 rounded-lg border text-xs font-medium text-right outline-none"
                                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                                />
                                            ) : (
                                                <span>{row.discountPercent}%</span>
                                            )}
                                        </td>

                                        {/* Taxable Amount */}
                                        <td className="p-3 text-right font-black" style={{ color: T.textPrimary }}>
                                            ₹{row.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </td>

                                        {/* Delete Row Button */}
                                        {canEdit && (
                                            <td className="p-3 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteItem(row.id)}
                                                    className="p-1 rounded-lg transition cursor-pointer"
                                                    style={{ color: T.textMuted }}
                                                    onMouseEnter={e => { e.currentTarget.style.color = T.error; e.currentTarget.style.background = T.errorDim }}
                                                    onMouseLeave={e => { e.currentTarget.style.color = T.textMuted; e.currentTarget.style.background = 'transparent' }}
                                                    title="Remove line item"
                                                >
                                                    <span className="material-symbols-outlined text-[16px]">delete</span>
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Real-time GST & Net Payable Summary Card */}
                <div className="p-5 rounded-2xl border flex flex-col gap-4 shadow-sm" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                            Indian GST Tax Breakdown ({gstSplit.isIntrastate ? 'Intrastate 50/50' : 'Interstate 100%'})
                        </span>
                        <span className="text-[11px]" style={{ color: T.textMuted }}>
                            Seller: <span className="font-mono font-bold" style={{ color: T.textPrimary }}>{gstSplit.sellerState}</span> | Buyer:{' '}
                            <span className="font-mono font-bold" style={{ color: T.textPrimary }}>{gstSplit.buyerState}</span>
                        </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                        <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Gross Total</p>
                            <p className="text-xs font-bold mt-1" style={{ color: T.textPrimary }}>₹{totalGross.toFixed(2)}</p>
                        </div>

                        <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Discount</p>
                            <p className="text-xs font-bold mt-1" style={{ color: T.textPrimary }}>₹{totalDiscount.toFixed(2)}</p>
                        </div>

                        <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Taxable</p>
                            <p data-testid="quote-taxable-amount" className="text-xs font-black mt-1" style={{ color: T.textPrimary }}>
                                ₹{totalTaxable.toFixed(2)}
                            </p>
                        </div>

                        {gstSplit.isIntrastate ? (
                            <>
                                <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>CGST ({gstSplit.cgstRate}%)</p>
                                    <p data-testid="quote-cgst-amount" className="text-xs font-black mt-1" style={{ color: T.primary }}>
                                        ₹{gstSplit.cgstAmount.toFixed(2)}
                                    </p>
                                </div>
                                <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>SGST ({gstSplit.sgstRate}%)</p>
                                    <p data-testid="quote-sgst-amount" className="text-xs font-black mt-1" style={{ color: T.primary }}>
                                        ₹{gstSplit.sgstAmount.toFixed(2)}
                                    </p>
                                </div>
                            </>
                        ) : (
                            <div className="p-3.5 rounded-xl border col-span-2" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                                <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>IGST ({gstSplit.igstRate}%)</p>
                                <p data-testid="quote-igst-amount" className="text-xs font-black mt-1" style={{ color: '#8b5cf6' }}>
                                    ₹{gstSplit.igstAmount.toFixed(2)}
                                </p>
                            </div>
                        )}

                        <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Round Off</p>
                            <p data-testid="quote-roundoff-amount" className="text-xs font-bold mt-1" style={{ color: T.textSecondary }}>
                                {gstSplit.roundOff >= 0 ? `+₹${gstSplit.roundOff.toFixed(2)}` : `-₹${Math.abs(gstSplit.roundOff).toFixed(2)}`}
                            </p>
                        </div>
                    </div>

                    {/* Net Payable Banner & Save Button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t" style={{ borderColor: T.borderSubtle }}>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                Net Payable (Section 170 CGST Act Round-off)
                            </p>
                            <p data-testid="quote-net-payable" className="text-2xl font-black mt-0.5" style={{ color: '#10b981' }}>
                                ₹{gstSplit.netPayable.toLocaleString('en-IN')}
                            </p>
                        </div>

                        {canEdit && (
                            <div className="flex flex-col items-end gap-2">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                    <button
                                        type="button"
                                        data-testid="quote-preview-pdf-btn"
                                        onClick={() => openQuoteModal('preview')}
                                        disabled={lineItems.length === 0}
                                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-50"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                                        <span>Preview Quote PDF</span>
                                        {!pdfUnlocked && <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500/20 text-amber-400">PRO</span>}
                                    </button>

                                    <button
                                        type="button"
                                        data-testid="quote-send-btn"
                                        onClick={() => openQuoteModal('send')}
                                        disabled={lineItems.length === 0}
                                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-50"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <span className="material-symbols-outlined text-[16px]">send</span>
                                        <span>Send Quote</span>
                                        {!pdfUnlocked && <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500/20 text-amber-400">PRO</span>}
                                    </button>

                                    {!isNone && !(deal?.tallySalesOrderNo || deal?.busySalesOrderNo) && (
                                        <button
                                            type="button"
                                            data-testid="quote-convert-so-btn"
                                            onClick={handleConvertToSalesOrder}
                                            disabled={convertingSo || lineItems.length === 0}
                                            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                            style={{ background: '#2563eb' }}
                                        >
                                            <span className="material-symbols-outlined text-[16px]">{convertingSo ? 'sync' : 'receipt_long'}</span>
                                            <span>{convertingSo ? 'Converting...' : 'Convert to Sales Order'}</span>
                                            {!erpUnlocked && <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-white/20 text-white">PRO</span>}
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        data-testid="quote-save-btn"
                                        onClick={handleSaveQuote}
                                        disabled={saving || lineItems.length === 0}
                                        className="flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-black text-sm transition shadow-md disabled:opacity-50 cursor-pointer"
                                        style={{
                                            background: isConnected ? '#10b981' : '#f59e0b',
                                            color: isConnected ? '#fff' : '#000',
                                        }}
                                        onMouseEnter={e => e.currentTarget.style.opacity = '0.9'}
                                        onMouseLeave={e => e.currentTarget.style.opacity = '1.0'}
                                    >
                                        <span className="material-symbols-outlined text-[18px]">
                                            {saving ? 'sync' : (isConnected ? 'save' : 'cloud_upload')}
                                        </span>
                                        {saving
                                            ? 'Saving Quote...'
                                            : (isConnected ? 'Save Quote & Update Deal' : `Save Offline Quote (Queues for ${isBusy ? 'BUSY' : 'Tally'} Sync)`)}
                                    </button>
                                </div>
                                <span className="text-[10px]" style={{ color: T.textMuted }}>
                                    {isConnected
                                        ? `✓ Live ${erpLabel} connection verified · Stock will be reserved.`
                                        : `ℹ️ Saved to CRM · Will sync to ${erpLabel} when connection restores.`}
                                </span>
                            </div>
                        )}
                    </div>
                </div>
                </>
            )}

            <DealDocumentPreviewModal
                isOpen={docModal.isOpen}
                onClose={() => setDocModal(prev => ({ ...prev, isOpen: false }))}
                deal={deal}
                docType={docModal.docType}
                initialTab={docModal.initialTab}
                onSent={() => { if (onDealUpdated) onDealUpdated() }}
            />
        </div>
    )
}
