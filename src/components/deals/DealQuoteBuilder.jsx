import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import manufacturingAPI from '../../api/manufacturing'
import { fetchTallyConnectionStatus, fetchBusyConnectionStatus } from '../../store/dealsSlice'
import {
    checkGodownAvailability,
    computeLineItemAmounts,
    computeMixedQuoteSummary,
} from '../../utils/tallyGstUtils'
import { checkMaterialCenterAvailability } from '../../utils/busyGstUtils'
import { T } from '../../constants/theme'
import TallyConnectionBadge from './TallyConnectionBadge'
import BusyConnectionBadge from './BusyConnectionBadge'
import DealDocumentPreviewModal from './DealDocumentPreviewModal'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'
import SearchableSelect from '../SearchableSelect'
import ErpAccountLedgerBanner from './ErpAccountLedgerBanner'

const resolveLocationName = (loc) => {
    if (!loc) return ''
    if (typeof loc === 'string') return loc
    return loc.centerName || loc.materialCenterName || loc.godownName || loc.name || ''
}

const normalizeInventoryItem = (inv) => {
    const itemName = inv?.itemName || inv?.busyItemName || inv?.tallyItemName || inv?.name || ''
    const candidates = [inv?.closingRate, inv?.standardSellingPrice, inv?.sellingPrice, inv?.salePrice]
    const resolvedRate = candidates.map(Number).find(n => Number.isFinite(n) && n > 0) || 0
    const rawTax = inv?.gstRate ?? inv?.taxRate
    const resolvedGstRate = (rawTax !== '' && rawTax != null) ? Number(rawTax) : 0
    const balances = inv?.materialCenterBalances || inv?.materialCenters || inv?.centerBalances || inv?.godowns || inv?.godownBalances || []
    return {
        ...inv,
        itemName,
        partNumber: inv?.partNumber || inv?.itemCode || inv?.sku || '',
        hsnCode: inv?.hsnCode || '',
        unit: inv?.baseUnit || inv?.unit || inv?.uom || '',
        resolvedRate,
        resolvedGstRate,
        balances: Array.isArray(balances) ? balances : [],
    }
}

const mergeInventoryItems = (existing, incoming) => {
    const map = new Map()
    for (const item of existing) {
        if (item?.itemName) map.set(item.itemName, item)
    }
    for (const item of incoming) {
        if (item?.itemName) map.set(item.itemName, item)
    }
    return Array.from(map.values())
}

const toInventoryOption = (inv) => {
    const name = inv.itemName || ''
    const meta = []
    if (inv.partNumber) meta.push(`Part: ${inv.partNumber}`)
    if (inv.hsnCode) meta.push(`HSN: ${inv.hsnCode}`)
    if (inv.resolvedRate > 0) meta.push(`₹${inv.resolvedRate.toLocaleString('en-IN')}`)
    const bal = inv.closingBalance ?? inv.balance
    if (bal != null) {
        const unitSuffix = inv.unit ? ` ${inv.unit}` : ''
        meta.push(`Stock: ${bal}${unitSuffix}`)
    }
    return {
        id: name,
        label: name,
        sublabel: meta.join(' • '),
        item: inv,
    }
}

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
    const reorderUnlocked = isFeatureUnlockedStrict(entitlements, 'manufacturingReorder', role)
    const [atpMap, setAtpMap] = useState({})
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

    const [offlineModeChoice, setOfflineModeChoice] = useState('cached') // 'cached' | 'wait'
    const [liveBanner, setLiveBanner] = useState(null)
    const [prevConnected, setPrevConnected] = useState(isConnected)

    const [lineItems, setLineItems] = useState([])
    const [inventory, setInventory] = useState([])
    const inventoryRef = useRef([])
    useEffect(() => {
        inventoryRef.current = inventory
    }, [inventory])
    const [locations, setLocations] = useState([])
    const [defaultLocation, setDefaultLocation] = useState('')
    const [sellerGstin, setSellerGstin] = useState('')
    const [sellerStateCode, setSellerStateCode] = useState('')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [errorMsg, setErrorMsg] = useState(null)
    const [successMsg, setSuccessMsg] = useState(null)
    const [docModal, setDocModal] = useState({ isOpen: false, docType: 'QUOTE', initialTab: 'preview' })
    const [convertingSo, setConvertingSo] = useState(false)
    const [companyDefaultMaxDisc, setCompanyDefaultMaxDisc] = useState(100)
    const [quoteMeta, setQuoteMeta] = useState({
        quoteVersion: deal?.quoteVersion || 1,
        quoteStatus: deal?.quoteStatus || 'DRAFT',
        quoteApprovedBy: deal?.quoteApprovedBy || null,
        quoteApprovalChannel: deal?.quoteApprovalChannel || null,
        quoteApprovalNote: deal?.quoteApprovalNote || null,
    })
    const [approvalModal, setApprovalModal] = useState({
        isOpen: false,
        channel: 'PHONE_CALL',
        approvedBy: deal?.contact?.firstName ? `${deal.contact.firstName} ${deal.contact.lastName || ''}`.trim() : '',
        note: '',
    })
    const [lifecycleLoading, setLifecycleLoading] = useState(false)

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

    const inventoryOptions = useMemo(() => inventory.map(toInventoryOption), [inventory])

    const resolveFallbackLocation = useCallback((cfg = {}, locList = []) => {
        const cfgDefault = cfg?.defaultGodown || cfg?.defaultMaterialCenter || ''
        if (cfgDefault) return cfgDefault
        const flaggedDefault = locList.find(l => l?.isDefault)
        return resolveLocationName(flaggedDefault) || resolveLocationName(locList[0]) || ''
    }, [])

    const fetchCatalogAndLocations = useCallback(async (searchQuery = '') => {
        const params = { size: 50 }
        if (searchQuery && searchQuery.trim()) params.search = searchQuery.trim()
        const [invRes, locRes] = await Promise.allSettled([
            isBusy ? busyAPI.getItems(params) : tallyAPI.getInventory(params),
            isBusy ? busyAPI.getMaterialCenters() : tallyAPI.getGodowns(),
        ])
        let normalizedInv = []
        if (invRes.status === 'fulfilled') {
            const raw = invRes.value?.data || invRes.value || []
            normalizedInv = (Array.isArray(raw) ? raw : [])
                .map(normalizeInventoryItem)
                .filter(i => i.itemName)
            setInventory(prev => mergeInventoryItems(prev, normalizedInv))
        }
        let locList = []
        if (locRes.status === 'fulfilled') {
            const rawLocs = locRes.value?.data || locRes.value || []
            locList = Array.isArray(rawLocs) ? rawLocs : []
            setLocations(locList)
        }
        return { normalizedInv, locList }
    }, [isBusy])

    const handleSearchInventory = useCallback(async (query) => {
        const trimmed = (query || '').trim()
        try {
            const params = { size: 50 }
            if (trimmed) params.search = trimmed
            const res = await (isBusy ? busyAPI.getItems(params) : tallyAPI.getInventory(params))
            const raw = res?.data || res || []
            const normalized = (Array.isArray(raw) ? raw : [])
                .map(normalizeInventoryItem)
                .filter(i => i.itemName)
            if (normalized.length > 0) {
                setInventory(prev => mergeInventoryItems(prev, normalized))
            }
            return normalized.map(toInventoryOption)
        } catch (err) {
            console.error('Inventory search failed, using cached catalog:', err)
            const qLower = trimmed.toLowerCase()
            const cached = inventoryRef.current
            const localMatches = qLower
                ? cached.filter(inv =>
                    inv.itemName.toLowerCase().includes(qLower) ||
                    (inv.partNumber || '').toLowerCase().includes(qLower) ||
                    (inv.hsnCode || '').toLowerCase().includes(qLower)
                  )
                : cached
            return localMatches.map(toInventoryOption)
        }
    }, [isBusy])

    const handleRefreshLiveInventory = async () => {
        if (!erpUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        setRefreshing(true)
        try {
            if (isBusy) dispatch(fetchBusyConnectionStatus(true))
            else dispatch(fetchTallyConnectionStatus(true))

            const [catalogRes, configRes] = await Promise.allSettled([
                fetchCatalogAndLocations(),
                (isBusy ? busyAPI : tallyAPI).getConfig(),
            ])
            if (configRes.status === 'fulfilled') {
                const cfg = configRes.value?.data || configRes.value || {}
                setSellerGstin(cfg.companyGstin || '')
                setSellerStateCode(cfg.stateCode || '')
                const locs = catalogRes.status === 'fulfilled' ? catalogRes.value.locList : locations
                const fallbackLoc = resolveFallbackLocation(cfg, locs)
                if (fallbackLoc) setDefaultLocation(fallbackLoc)
            }
            setLiveBanner(
                isBusy
                    ? '🟢 Live BUSY catalog and Material Center stock refreshed!'
                    : '🟢 Live Tally catalog and warehouse stock refreshed!'
            )
            setTimeout(() => setLiveBanner(null), 4000)
        } catch (err) {
            console.error('Failed to refresh inventory:', err)
        } finally {
            setRefreshing(false)
        }
    }

    // Auto-refresh when ERP reconnects
    useEffect(() => {
        const wasConnected = prevConnected
        if (wasConnected !== isConnected) {
            setPrevConnected(isConnected)
        }
        if (!erpUnlocked || isNone) return
        if (!wasConnected && isConnected) {
            setLiveBanner(`🟢 ${erpLabel} is now Online! Live stock and inventory loaded.`)
            const timer = setTimeout(() => setLiveBanner(null), 5000)
            fetchCatalogAndLocations().catch(() => {})
            return () => clearTimeout(timer)
        }
    }, [isConnected, prevConnected, isNone, erpLabel, erpUnlocked, fetchCatalogAndLocations])

    // Load initial data (always load saved quote line items; load ERP catalog/locations only if erpSync is licensed)
    useEffect(() => {
        let isMounted = true

        const loadData = async () => {
            if (!deal?.id) return
            setLoading(true)
            setErrorMsg(null)

            try {
                const api = isBusy ? busyAPI : tallyAPI

                const [summaryRes, invRes, locsRes, configRes] = await Promise.allSettled([
                    tallyAPI.getDealQuoteSummary(deal.id),
                    erpUnlocked && !isNone ? (isBusy ? busyAPI.getItems({ size: 50 }) : tallyAPI.getInventory({ size: 50 })) : Promise.resolve({ data: [] }),
                    erpUnlocked && !isNone ? (isBusy ? busyAPI.getMaterialCenters() : tallyAPI.getGodowns()) : Promise.resolve({ data: [] }),
                    erpUnlocked && !isNone ? api.getConfig() : Promise.resolve({ data: {} }),
                ])

                if (!isMounted) return

                let defaultMaxCap = 100
                const cfg = configRes.status === 'fulfilled' ? (configRes.value?.data || configRes.value || {}) : {}
                const lList = locsRes.status === 'fulfilled'
                    ? (Array.isArray(locsRes.value?.data || locsRes.value) ? (locsRes.value?.data || locsRes.value) : [])
                    : []

                setSellerGstin(cfg.companyGstin || '')
                setSellerStateCode(cfg.stateCode || '')
                if (cfg.defaultMaxDiscountPercent != null && Number(cfg.defaultMaxDiscountPercent) < 100) {
                    defaultMaxCap = Number(cfg.defaultMaxDiscountPercent)
                }
                setCompanyDefaultMaxDisc(defaultMaxCap)
                setLocations(lList)

                const resolvedDefaultLoc = resolveFallbackLocation(cfg, lList)
                setDefaultLocation(resolvedDefaultLoc)

                if (invRes.status === 'fulfilled') {
                    const invList = invRes.value?.data || invRes.value || []
                    const normalized = (Array.isArray(invList) ? invList : [])
                        .map(normalizeInventoryItem)
                        .filter(i => i.itemName)
                    setInventory(normalized)
                }

                if (summaryRes.status === 'fulfilled') {
                    const sum = summaryRes.value?.data || summaryRes.value || {}
                    const loadedItems = Array.isArray(sum.lineItems) ? sum.lineItems : []
                    setQuoteMeta({
                        quoteVersion: sum.quoteVersion || deal?.quoteVersion || 1,
                        quoteStatus: sum.quoteStatus || deal?.quoteStatus || 'DRAFT',
                        quoteApprovedBy: sum.quoteApprovedBy || deal?.quoteApprovedBy || null,
                        quoteApprovalChannel: sum.quoteApprovalChannel || deal?.quoteApprovalChannel || null,
                        quoteApprovalNote: sum.quoteApprovalNote || deal?.quoteApprovalNote || null,
                    })
                    setLineItems(
                        loadedItems.length > 0
                            ? loadedItems.map(item => ({
                                  id: item.id || `item-${Date.now()}-${Math.random()}`,
                                  itemId: item.itemId || null,
                                  itemName: item.itemName || item.busyItemName || item.tallyItemName || item.productName || '',
                                  partNumber: item.partNumber || item.itemCode || item.sku || '',
                                  hsnCode: item.hsnCode || '',
                                  unit: item.unit || item.baseUnit || '',
                                  godownId: item.godownId || null,
                                  godownName: item.godownName || resolvedDefaultLoc,
                                  quantity: Number(item.quantity) || 1,
                                  rate: Number(item.rate ?? item.unitPrice ?? 0),
                                  baseDiscountPercent: Number(item.baseDiscountPercent ?? item.discountPercent ?? 0),
                                  extraDiscountPercent: Number(item.extraDiscountPercent ?? 0),
                                  discountPercent: Number(item.discountPercent ?? 0),
                                  maxDiscountPercent: Number(item.maxDiscountPercent ?? defaultMaxCap),
                                  taxRate: Number(item.taxRate ?? item.gstRate ?? 0),
                              }))
                            : []
                    )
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
    }, [deal?.id, isBusy, isNone, erpUnlocked, resolveFallbackLocation])

    // Line items mutations
    const resolveEffectiveCap = (invItem) => {
        const itemCap = invItem?.maxDiscountPercent != null ? Number(invItem.maxDiscountPercent) : 100
        if (itemCap < 100) return itemCap
        return companyDefaultMaxDisc < 100 ? companyDefaultMaxDisc : 100
    }

    const handleAddItem = (preset = null) => {
        const normalizedPreset = preset ? normalizeInventoryItem(preset) : null
        const defaultLocObj = locations.find(l => l?.isDefault) || locations[0]
        const resolvedLoc = defaultLocation || resolveLocationName(defaultLocObj) || ''
        const baseDisc = normalizedPreset?.defaultDiscountPercent != null ? Number(normalizedPreset.defaultDiscountPercent) : 0
        const newItem = {
            id: `temp-${Date.now()}-${Math.random()}`,
            itemId: normalizedPreset?.id || null,
            itemName: normalizedPreset?.itemName || '',
            partNumber: normalizedPreset?.partNumber || '',
            hsnCode: normalizedPreset?.hsnCode || '',
            unit: normalizedPreset?.unit || '',
            godownId: defaultLocObj?.id || null,
            godownName: resolvedLoc,
            quantity: 1,
            rate: normalizedPreset?.resolvedRate ?? 0,
            baseDiscountPercent: baseDisc,
            extraDiscountPercent: 0,
            discountPercent: baseDisc,
            maxDiscountPercent: resolveEffectiveCap(normalizedPreset),
            taxRate: normalizedPreset?.resolvedGstRate ?? 0,
        }
        setLineItems(prev => [...prev, newItem])
    }

    const handleUpdateItem = (id, field, value, selectedOption = null) => {
        setLineItems(prev =>
            prev.map(item => {
                if (item.id !== id) return item

                // Auto-fill live rate, partNumber, hsnCode, unit, taxRate, and ERP default/max discount on item selection
                if (field === 'itemName') {
                    if (!value) {
                        const extraDisc = Number(item.extraDiscountPercent) || 0
                        return {
                            ...item,
                            itemId: null,
                            itemName: '',
                            partNumber: '',
                            hsnCode: '',
                            unit: '',
                            rate: 0,
                            baseDiscountPercent: 0,
                            discountPercent: extraDisc,
                            maxDiscountPercent: resolveEffectiveCap(null),
                            taxRate: 0,
                        }
                    }
                    const found = selectedOption?.item
                        || inventory.find(inv => inv.itemName === value)
                    const baseDisc = found?.defaultDiscountPercent != null ? Number(found.defaultDiscountPercent) : 0
                    const extraDisc = Number(item.extraDiscountPercent) || 0
                    const fallbackRowLoc = item.godownName
                        || defaultLocation
                        || resolveLocationName(found?.balances?.[0])
                        || resolveLocationName(locations[0])
                        || ''
                    return {
                        ...item,
                        itemId: found?.id || null,
                        itemName: value,
                        partNumber: found?.partNumber || '',
                        hsnCode: found?.hsnCode || '',
                        unit: found?.unit || '',
                        godownName: fallbackRowLoc,
                        rate: found ? found.resolvedRate : item.rate,
                        baseDiscountPercent: baseDisc,
                        discountPercent: baseDisc + extraDisc,
                        maxDiscountPercent: resolveEffectiveCap(found),
                        taxRate: found ? found.resolvedGstRate : item.taxRate,
                    }
                }

                if (field === 'godownName') {
                    const matchedLoc = locations.find(l => resolveLocationName(l) === value)
                    return {
                        ...item,
                        godownName: value,
                        godownId: selectedOption?.godownId ?? matchedLoc?.id ?? null,
                    }
                }

                if (field === 'baseDiscountPercent' || field === 'extraDiscountPercent') {
                    const numVal = value === '' ? '' : Number(value)
                    const nextBase = field === 'baseDiscountPercent' ? (numVal === '' ? 0 : numVal) : (Number(item.baseDiscountPercent) || 0)
                    const nextExtra = field === 'extraDiscountPercent' ? (numVal === '' ? 0 : numVal) : (Number(item.extraDiscountPercent) || 0)
                    return {
                        ...item,
                        [field]: numVal,
                        discountPercent: Number((nextBase + nextExtra).toFixed(2)),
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
    const buyerStateCode = deal?.account?.stateCode || ''
    const atpSignature = lineItems.map(i => `${i.itemName || ''}:${i.quantity || 0}`).join('|')

    useEffect(() => {
        if (!reorderUnlocked || !atpSignature) return
        const itemsPayload = lineItems
            .filter(i => i.itemName && i.itemName.trim())
            .map(i => ({ itemName: i.itemName.trim(), quantity: Number(i.quantity) || 1 }))
        if (itemsPayload.length === 0) return
        let cancelled = false
        const timer = setTimeout(() => {
            manufacturingAPI.checkAtp(deal?.account?.id, itemsPayload)
                .then(res => {
                    if (cancelled) return
                    const map = {}
                    for (const c of (res?.checks || [])) {
                        if (c?.itemName) map[c.itemName.trim().toLowerCase()] = c
                    }
                    setAtpMap(map)
                })
                .catch(() => {})
        }, 300)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reorderUnlocked, deal?.account?.id, atpSignature])

    const activeAtpMap = reorderUnlocked && atpSignature ? atpMap : {}

    const computedRows = lineItems.map(item => {
        const { gross, discount, taxable } = computeLineItemAmounts(
            Number(item.quantity) || 0,
            Number(item.rate) || 0,
            Number(item.discountPercent) || 0
        )

        const matchedCatalog = inventory.find(inv => inv.itemName === item.itemName)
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
            matchedCatalog,
            resolvedUnit: item.unit || matchedCatalog?.unit || '',
            gross,
            discount,
            taxable,
            availability,
            atpInfo: activeAtpMap[(item.itemName || '').trim().toLowerCase()] || null,
        }
    })

    const gstSplit = computeMixedQuoteSummary(sellerGstin, buyerGstin, lineItems, sellerStateCode, buyerStateCode)
    const totalGross = gstSplit.totalGross
    const totalDiscount = gstSplit.totalDiscount
    const totalTaxable = gstSplit.totalTaxable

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

        const exceededCapItem = lineItems.find(i => {
            const tot = Number(i.discountPercent) || 0
            const cap = Number(i.maxDiscountPercent ?? companyDefaultMaxDisc ?? 100)
            return tot > cap
        })
        if (exceededCapItem) {
            const cap = Number(exceededCapItem.maxDiscountPercent ?? companyDefaultMaxDisc ?? 100)
            setErrorMsg(`Total discount (${exceededCapItem.discountPercent}%) exceeds allowed ceiling (${cap}%) for "${exceededCapItem.itemName}".`)
            return
        }

        setSaving(true)
        setErrorMsg(null)
        setSuccessMsg(null)

        try {
            const apiPayload = lineItems.map(item => ({
                itemId: item.itemId || undefined,
                itemName: item.itemName.trim(),
                tallyItemName: item.itemName.trim(),
                busyItemName: item.itemName.trim(),
                partNumber: item.partNumber || '',
                hsnCode: item.hsnCode || undefined,
                unit: item.unit || undefined,
                godownId: item.godownId || undefined,
                godownName: item.godownName || defaultLocation || undefined,
                quantity: Number(item.quantity) || 1,
                unitPrice: Number(item.rate) || 0,
                rate: Number(item.rate) || 0,
                baseDiscountPercent: Number(item.baseDiscountPercent) || 0,
                extraDiscountPercent: Number(item.extraDiscountPercent) || 0,
                discountPercent: Number(item.discountPercent) || 0,
                gstRate: (item.taxRate !== '' && item.taxRate != null) ? Number(item.taxRate) : 0,
                taxRate: (item.taxRate !== '' && item.taxRate != null) ? Number(item.taxRate) : 0,
            }))

            const api = isBusy ? busyAPI : tallyAPI
            const res = await api.setDealLineItems(deal.id, apiPayload)
            const savedData = res?.data || res || {}
            if (savedData.quoteVersion) {
                setQuoteMeta({
                    quoteVersion: savedData.quoteVersion,
                    quoteStatus: savedData.quoteStatus || 'DRAFT',
                    quoteApprovedBy: savedData.quoteApprovedBy || null,
                    quoteApprovalChannel: savedData.quoteApprovalChannel || null,
                    quoteApprovalNote: savedData.quoteApprovalNote || null,
                })
            }
            setSuccessMsg(`Quote v${savedData.quoteVersion || quoteMeta.quoteVersion || 1} saved and synchronized with Deal (${erpLabel})!`)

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
                <AppIcon name="sync" className="text-[28px] animate-spin block mb-2" style={{ color: T.primary }} />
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
                    <p className="text-xs mt-0.5 flex items-center gap-2 flex-wrap" style={{ color: T.textMuted }}>
                        <span>Configure itemized finished goods, {locationHeader}, Tally discounts & GST.</span>
                        <span
                            data-testid="quote-builder-status-pill"
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                quoteMeta.quoteStatus === 'APPROVED'
                                    ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                                    : quoteMeta.quoteStatus === 'REVISION_REQUESTED'
                                    ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                                    : quoteMeta.quoteStatus === 'SENT'
                                    ? 'bg-sky-500/10 text-sky-500 border-sky-500/30'
                                    : 'bg-slate-500/10 text-slate-500 border-slate-500/30'
                            }`}
                        >
                            Quote v{quoteMeta.quoteVersion || 1} · {String(quoteMeta.quoteStatus || 'DRAFT').replace(/_/g, ' ')}
                        </span>
                        {quoteMeta.quoteApprovedBy && quoteMeta.quoteStatus === 'APPROVED' && (
                            <span className="text-[10px] font-semibold text-emerald-500">
                                Approved by {quoteMeta.quoteApprovedBy} ({String(quoteMeta.quoteApprovalChannel || 'MANUAL').replace(/_/g, ' ')})
                            </span>
                        )}
                    </p>
                </div>
                {canEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                        {lineItems.length > 0 && quoteMeta.quoteStatus !== 'REVISION_REQUESTED' && (
                            <button
                                type="button"
                                data-testid="quote-revise-btn"
                                disabled={lifecycleLoading}
                                onClick={async () => {
                                    setLifecycleLoading(true)
                                    setErrorMsg(null)
                                    try {
                                        const res = await tallyAPI.reviseQuote(deal.id, { reason: 'Customer requested revision during review call' })
                                        const sum = res?.data || res || {}
                                        setQuoteMeta(p => ({ ...p, quoteVersion: sum.quoteVersion || p.quoteVersion, quoteStatus: 'REVISION_REQUESTED', quoteApprovedBy: null }))
                                        setSuccessMsg('Quote marked for revision. Update items or extra discount and save to create next version.')
                                        window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal.id } }))
                                        if (onDealUpdated) onDealUpdated()
                                    } catch (e) {
                                        setErrorMsg(e?.response?.data?.message || 'Failed to mark revision')
                                    } finally {
                                        setLifecycleLoading(false)
                                    }
                                }}
                                className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer"
                                style={{ background: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.3)', color: '#d97706' }}
                            >
                                <AppIcon name="edit_note" className="text-[15px]" />
                                <span>Request Revision</span>
                            </button>
                        )}
                        {lineItems.length > 0 && quoteMeta.quoteStatus !== 'APPROVED' && (
                            <button
                                type="button"
                                data-testid="quote-approve-btn"
                                disabled={lifecycleLoading}
                                onClick={() => setApprovalModal(p => ({ ...p, isOpen: true }))}
                                className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer"
                                style={{ background: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.35)', color: '#059669' }}
                            >
                                <AppIcon name="verified" className="text-[15px]" />
                                <span>Approve on Call</span>
                            </button>
                        )}
                        {!isNone && (
                            <button
                                type="button"
                                onClick={handleRefreshLiveInventory}
                                disabled={refreshing}
                                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer"
                                style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                title={`Fetch latest stock and rates directly from ${erpLabel}`}
                            >
                                <AppIcon name="sync" className={`text-[16px] ${refreshing ? 'animate-spin' : ''}`} />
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
                            <AppIcon name="add" className="text-[16px]" />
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
                        <AppIcon name="verified" className="text-[18px]" />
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

            {/* ERP Party Ledger Readiness Check (Create / Link Ledger directly from Quote Builder) */}
            {erpUnlocked && !isNone && (isConnected || !deal?.account?.id) && (
                <ErpAccountLedgerBanner
                    accountId={deal?.account?.id}
                    account={deal?.account}
                    provider={activeErp}
                    compact
                />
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
                                <AppIcon name="cloud_off" className="text-[20px]" />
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
                                <AppIcon name="inventory_2" className="text-[15px]" />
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
                                <AppIcon name="sync" className="text-[15px]" />
                                Wait for Live {isBusy ? 'BUSY' : 'Tally'}
                            </button>
                        </div>
                    </div>

                    {offlineModeChoice === 'cached' && (
                        <div
                            className="text-[11px] flex items-center gap-2 pt-2 border-t"
                            style={{ borderColor: 'rgba(245, 158, 11, 0.2)', color: T.textSecondary }}
                        >
                            <AppIcon name="info" className="text-[15px] text-amber-400" />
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
                    <AppIcon name="error" className="text-[18px]" />
                    <span>{errorMsg}</span>
                </div>
            )}
            {successMsg && (
                <div className="p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2" style={{ background: T.successDim, borderColor: T.success + '40', color: T.success }}>
                    <AppIcon name="check_circle" className="text-[18px]" />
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
                        <AppIcon name="hourglass_top" className="text-[30px] animate-pulse" />
                    </div>
                    <div className="max-w-md">
                        <h4 className="text-sm font-black" style={{ color: T.textPrimary }}>
                            Waiting for {erpLabel} to Connect...
                        </h4>
                        <p className="text-xs mt-1 leading-relaxed" style={{ color: T.textMuted }}>
                            Please start <strong>{erpLabel}</strong> and ensure your bridge daemon is running.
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
                            <AppIcon name="refresh" className="text-[16px]" />
                            Check Connection Now
                        </button>
                        <button
                            type="button"
                            onClick={() => setOfflineModeChoice('cached')}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        >
                            <AppIcon name="inventory_2" className="text-[16px]" />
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
                            <AppIcon name="inventory_2" className="text-[24px]" />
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
                                    <th className="p-3 w-44">Disc % (Tally + Extra)</th>
                                    <th className="p-3 w-28 text-right">Taxable (₹)</th>
                                    {canEdit && <th className="p-3 w-12 text-center"></th>}
                                </tr>
                            </thead>
                            <tbody>
                                {computedRows.map((row) => {
                                    const unitSuffix = row.resolvedUnit ? ` ${row.resolvedUnit}` : ''
                                    const locBalanceMap = new Map()
                                    if (row.matchedCatalog?.balances) {
                                        for (const b of row.matchedCatalog.balances) {
                                            const bName = resolveLocationName(b)
                                            if (bName) locBalanceMap.set(bName, b.balance ?? b.closingBalance ?? b.stock)
                                        }
                                    }
                                    const locOptionMap = new Map()
                                    for (const loc of locations) {
                                        const lName = resolveLocationName(loc)
                                        if (!lName) continue
                                        const bal = locBalanceMap.get(lName)
                                        locOptionMap.set(lName, {
                                            id: lName,
                                            label: lName,
                                            sublabel: bal != null ? `Stock: ${bal}${unitSuffix}` : undefined,
                                            godownId: loc?.id ?? null,
                                        })
                                    }
                                    for (const [lName, bal] of locBalanceMap.entries()) {
                                        if (!locOptionMap.has(lName)) {
                                            locOptionMap.set(lName, {
                                                id: lName,
                                                label: lName,
                                                sublabel: bal != null ? `Stock: ${bal}${unitSuffix}` : undefined,
                                                godownId: null,
                                            })
                                        }
                                    }
                                    if (row.godownName && !locOptionMap.has(row.godownName)) {
                                        locOptionMap.set(row.godownName, {
                                            id: row.godownName,
                                            label: row.godownName,
                                            godownId: row.godownId ?? null,
                                        })
                                    }
                                    const locationOptions = Array.from(locOptionMap.values())

                                    return (
                                    <tr key={row.id} className="transition" style={{ borderBottom: '1px solid ' + T.borderSubtle, color: T.textPrimary }}>
                                        {/* Product Selector */}
                                        <td className="p-3 min-w-[230px]">
                                            {canEdit ? (
                                                <div className="flex flex-col gap-1">
                                                    <SearchableSelect
                                                        compact
                                                        creatable
                                                        maxItems={25}
                                                        minMenuWidth={340}
                                                        minSearchLength={0}
                                                        value={row.itemName}
                                                        options={inventoryOptions}
                                                        onSearch={erpUnlocked && !isNone ? handleSearchInventory : undefined}
                                                        onChange={(val, opt) => handleUpdateItem(row.id, 'itemName', val, opt)}
                                                        placeholder={isNone ? 'Search or enter product...' : `Search ${erpLabel} product, part no, HSN...`}
                                                        searchPlaceholder="Type product name, part no, or HSN..."
                                                    />
                                                    {(row.partNumber || row.hsnCode || row.taxRate != null) && (
                                                        <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono" style={{ color: T.textMuted }}>
                                                            {row.partNumber && <span>Part: {row.partNumber}</span>}
                                                            {row.hsnCode && <span>HSN: {row.hsnCode}</span>}
                                                            {row.itemName && <span>GST: {row.taxRate ?? 0}%</span>}
                                                        </div>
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
                                        <td className="p-3 min-w-[180px]">
                                            <div className="flex flex-col gap-1">
                                                {canEdit ? (
                                                    <SearchableSelect
                                                        compact
                                                        creatable
                                                        clearable={false}
                                                        maxItems={25}
                                                        minMenuWidth={220}
                                                        value={row.godownName}
                                                        options={locationOptions}
                                                        onChange={(val, opt) => handleUpdateItem(row.id, 'godownName', val, opt)}
                                                        placeholder={`Select ${locationHeader.toLowerCase()}...`}
                                                        searchPlaceholder={`Search ${locationHeader.toLowerCase()}...`}
                                                    />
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
                                                                    Live Stock: {row.availability.availableStock}{unitSuffix}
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
                                                                    <AppIcon name="warning" className="text-[11px]" />
                                                                    Live Shortfall: {row.availability.shortfall}{unitSuffix} (Stock: {row.availability.availableStock})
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
                                                                    <AppIcon name="history" className="text-[11px]" />
                                                                    Cached Stock: {row.availability.availableStock}{unitSuffix} (Offline)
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
                                                                    <AppIcon name="warning" className="text-[11px]" />
                                                                    Cached Shortfall: {row.availability.shortfall}{unitSuffix} (Cached: {row.availability.availableStock})
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                )}
                                                {row.atpInfo && row.atpInfo.atpWarning !== 'UNTRACKED' && (
                                                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border"
                                                            style={{
                                                                background: row.atpInfo.atpWarning === 'SHORTFALL'
                                                                    ? 'rgba(239,68,68,0.1)'
                                                                    : (row.atpInfo.atpWarning === 'BELOW_ROL_AFTER_ORDER' ? 'rgba(245,158,11,0.1)' : 'rgba(16,185,129,0.08)'),
                                                                borderColor: row.atpInfo.atpWarning === 'SHORTFALL'
                                                                    ? 'rgba(239,68,68,0.35)'
                                                                    : (row.atpInfo.atpWarning === 'BELOW_ROL_AFTER_ORDER' ? 'rgba(245,158,11,0.35)' : 'rgba(16,185,129,0.28)'),
                                                                color: row.atpInfo.atpWarning === 'SHORTFALL'
                                                                    ? '#ef4444'
                                                                    : (row.atpInfo.atpWarning === 'BELOW_ROL_AFTER_ORDER' ? '#d97706' : '#059669'),
                                                            }}
                                                            title={`ERP On-Hand ${row.atpInfo.onHandQty} minus CRM Committed ${row.atpInfo.committedQty}`}
                                                        >
                                                            ATP: {row.atpInfo.availableToPromise}
                                                            {Number(row.atpInfo.committedQty || 0) > 0 ? ` (${row.atpInfo.committedQty} reserved)` : ''}
                                                            {row.atpInfo.leadTimeDays ? ` • Lead ${row.atpInfo.leadTimeDays}d` : ''}
                                                        </span>
                                                        {row.atpInfo.blanketContract && (
                                                            <button
                                                                type="button"
                                                                disabled={!canEdit}
                                                                onClick={() => handleUpdateItem(row.id, 'rate', row.atpInfo.blanketContract.unitRate)}
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer disabled:cursor-default"
                                                                style={{
                                                                    background: T.primaryDim,
                                                                    borderColor: T.primary + '50',
                                                                    color: T.primary,
                                                                }}
                                                                title="Click to apply locked Blanket Contract unit rate"
                                                            >
                                                                Contract ₹{row.atpInfo.blanketContract.unitRate} ({row.atpInfo.blanketContract.remainingQty} left)
                                                            </button>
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

                                        {/* Live Tally Discount + Extra Discount % */}
                                        <td className="p-3">
                                            {(() => {
                                                const cap = Number(row.maxDiscountPercent ?? companyDefaultMaxDisc ?? 100)
                                                const totalPct = Number(row.discountPercent) || 0
                                                const overCap = totalPct > cap
                                                return canEdit ? (
                                                    <div className="flex flex-col gap-1">
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max={cap}
                                                                step="0.1"
                                                                title="Base discount % (live from Tally)"
                                                                data-testid="quote-base-disc-input"
                                                                value={row.baseDiscountPercent ?? 0}
                                                                onChange={e => handleUpdateItem(row.id, 'baseDiscountPercent', e.target.value)}
                                                                className="w-16 px-1.5 py-1 rounded-lg border text-xs font-medium text-right outline-none"
                                                                style={{ background: T.surfaceRaised, borderColor: overCap ? T.error : T.border, color: T.textPrimary }}
                                                            />
                                                            <span className="text-[10px] font-bold" style={{ color: T.textMuted }}>+</span>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max={cap}
                                                                step="0.1"
                                                                title="Extra CRM negotiated discount %"
                                                                data-testid="quote-extra-disc-input"
                                                                value={row.extraDiscountPercent ?? 0}
                                                                onChange={e => handleUpdateItem(row.id, 'extraDiscountPercent', e.target.value)}
                                                                className="w-16 px-1.5 py-1 rounded-lg border text-xs font-medium text-right outline-none"
                                                                style={{ background: T.surfaceRaised, borderColor: overCap ? T.error : T.border, color: T.textPrimary }}
                                                            />
                                                        </div>
                                                        <div className="flex items-center justify-between text-[9px] font-semibold">
                                                            <span style={{ color: overCap ? T.error : T.primary }}>
                                                                Total: {totalPct.toFixed(1)}%
                                                            </span>
                                                            {cap < 100 && (
                                                                <span style={{ color: overCap ? T.error : T.textMuted }}>
                                                                    Max {cap}%
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="font-medium">
                                                        {totalPct}%
                                                        {Number(row.extraDiscountPercent) > 0 && (
                                                            <span className="block text-[9px]" style={{ color: T.textMuted }}>
                                                                ({row.baseDiscountPercent || 0}% + {row.extraDiscountPercent}%)
                                                            </span>
                                                        )}
                                                    </span>
                                                )
                                            })()}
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
                                                    <AppIcon name="delete" className="text-[16px]" />
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                    )
                                })}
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
                                        <AppIcon name="picture_as_pdf" className="text-[16px]" />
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
                                        <AppIcon name="send" className="text-[16px]" />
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
                                            <AppIcon name={convertingSo ? 'sync' : 'receipt_long'} className="text-[16px]" />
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
                                        <AppIcon name={saving ? 'sync' : (isConnected ? 'save' : 'cloud_upload')} className="text-[18px]" />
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
                onSent={() => {
                    setQuoteMeta(p => ({ ...p, quoteStatus: p.quoteStatus === 'DRAFT' || p.quoteStatus === 'REVISION_REQUESTED' ? 'SENT' : p.quoteStatus }))
                    window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal.id } }))
                    if (onDealUpdated) onDealUpdated()
                }}
            />

            {approvalModal.isOpen && (
                <div className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <form
                        onSubmit={async (e) => {
                            e.preventDefault()
                            setLifecycleLoading(true)
                            setErrorMsg(null)
                            try {
                                const res = await tallyAPI.approveQuote(deal.id, {
                                    channel: approvalModal.channel,
                                    approvedBy: approvalModal.approvedBy?.trim() || undefined,
                                    note: approvalModal.note?.trim() || undefined,
                                })
                                const sum = res?.data || res || {}
                                setQuoteMeta({
                                    quoteVersion: sum.quoteVersion || quoteMeta.quoteVersion,
                                    quoteStatus: sum.quoteStatus || 'APPROVED',
                                    quoteApprovedBy: sum.quoteApprovedBy || approvalModal.approvedBy,
                                    quoteApprovalChannel: sum.quoteApprovalChannel || approvalModal.channel,
                                    quoteApprovalNote: sum.quoteApprovalNote || approvalModal.note,
                                })
                                setApprovalModal(p => ({ ...p, isOpen: false }))
                                setSuccessMsg(`Quote v${sum.quoteVersion || quoteMeta.quoteVersion} approved (${approvalModal.channel.replace('_', ' ')}). Ready to convert to Sales Order!`)
                                window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal.id } }))
                                if (onDealUpdated) onDealUpdated()
                            } catch (err) {
                                setErrorMsg(err?.response?.data?.message || 'Failed to approve quotation')
                            } finally {
                                setLifecycleLoading(false)
                            }
                        }}
                        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl flex flex-col gap-3.5"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: T.borderSubtle }}>
                            <h3 className="text-sm font-bold flex items-center gap-2">
                                <AppIcon name="verified" className="text-[18px] text-emerald-500" />
                                Approve Quote v{quoteMeta.quoteVersion || 1}
                            </h3>
                            <button type="button" onClick={() => setApprovalModal(p => ({ ...p, isOpen: false }))} className="p-1 cursor-pointer" style={{ color: T.textMuted }}>
                                <AppIcon name="close" className="text-[18px]" />
                            </button>
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Confirmation Channel</label>
                                <select
                                    value={approvalModal.channel}
                                    onChange={e => setApprovalModal(p => ({ ...p, channel: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                >
                                    <option value="PHONE_CALL">Phone Call Confirmed</option>
                                    <option value="WHATSAPP">WhatsApp Confirmation</option>
                                    <option value="EMAIL">Email Sign-Off</option>
                                    <option value="IN_PERSON">In-Person / PO Received</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Confirmed By</label>
                                <input
                                    type="text"
                                    placeholder="Customer approver name"
                                    value={approvalModal.approvedBy}
                                    onChange={e => setApprovalModal(p => ({ ...p, approvedBy: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Approval Note</label>
                                <input
                                    type="text"
                                    placeholder="Call confirmation notes"
                                    value={approvalModal.note}
                                    onChange={e => setApprovalModal(p => ({ ...p, note: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                            <button type="button" onClick={() => setApprovalModal(p => ({ ...p, isOpen: false }))} className="px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}>Cancel</button>
                            <button type="submit" disabled={lifecycleLoading} className="px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer" style={{ background: '#059669' }}>
                                {lifecycleLoading ? 'Saving...' : 'Mark Approved'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}
