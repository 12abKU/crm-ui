import React, { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import { formatTallyError } from '../../utils/tallyGstUtils'
import { setDealSyncStatus } from '../../store/dealsSlice'
import { profileCache, getCachePrefix } from '../../utils/cacheUtils'
import { T } from '../../constants/theme'
import ConfirmModal from '../ui/ConfirmModal'
import DealDocumentPreviewModal from './DealDocumentPreviewModal'
import { usePipelineStages } from '../../hooks/usePipelineStages'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'
import ErpAccountLedgerBanner from './ErpAccountLedgerBanner'
import PdiQcBanner from './PdiQcBanner'

/**
 * TallyFulfillmentStepper
 * 3-Stage Order-to-Cash visual progress stepper:
 * Stage 1: Sales Order (Order reserved in Tally)
 * Stage 2: Delivery Challan (Goods packed & dispatched from Godown)
 * Stage 3: Sales Tax Invoice (Official billing & ledger debit)
 * 
 * Supports both automatic automation and manual stage-by-stage creation.
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function TallyFulfillmentStepper({ deal, onStatusUpdated, onOpenQuoteTab }) {
    const [actionLoading, setActionLoading] = useState(false)
    const [actionError, setActionError] = useState(null)
    const [actionSuccess, setActionSuccess] = useState(null)
    const [ledgerReady, setLedgerReady] = useState(true)
    const [lineItems, setLineItems] = useState([])
    const [quoteMeta, setQuoteMeta] = useState({
        quoteVersion: deal?.quoteVersion || 1,
        quoteStatus: deal?.quoteStatus || 'DRAFT',
        quoteApprovedBy: deal?.quoteApprovedBy || null,
        quoteApprovalChannel: deal?.quoteApprovalChannel || null,
    })
    const [approvalModal, setApprovalModal] = useState({
        isOpen: false,
        channel: 'PHONE_CALL',
        approvedBy: deal?.contact?.firstName ? `${deal.contact.firstName} ${deal.contact.lastName || ''}`.trim() : '',
        note: '',
        createSoAfter: false,
    })
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        confirmText: 'Confirm',
        confirmColor: '#2563eb',
        onConfirm: null,
    })

    const dispatch = useDispatch()
    const { getStageLabel, isWonStage } = usePipelineStages('DEAL', deal?.pipelineId || null)
    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const pdfUnlocked = isFeatureUnlockedStrict(entitlements, 'pdfReports', role)
    const samplingUnlocked = isFeatureUnlockedStrict(entitlements, 'manufacturingSampling', role)
    const pdiStatus = String(deal?.pdiQcStatus || 'NOT_REQUIRED').toUpperCase()
    const pdiBlocked = pdiStatus === 'PENDING' || pdiStatus === 'FAILED'
    const [docModal, setDocModal] = useState({ isOpen: false, docType: 'SALES_ORDER', initialTab: 'preview' })
    const [complianceModal, setComplianceModal] = useState({
        isOpen: false,
        mode: 'DISPATCH', // 'DISPATCH' | 'INVOICE'
        actionDate: new Date().toISOString().slice(0, 10),
        trackingNumber: '',
        transporterName: deal?.transporterName || '',
        transporterId: deal?.transporterId || '',
        vehicleNumber: deal?.vehicleNumber || '',
        distanceKm: deal?.dispatchDistanceKm || '',
        ewayBillNo: deal?.ewayBillNo || '',
        irn: deal?.einvoiceIrn || '',
        itemQtyOverrides: {},
    })
    const reduxSync = useSelector(state => state.deals?.syncStatuses?.[deal?.id])
    const { isConfigured, isConnected, tallyCompanyName } = useSelector(
        state => state.deals?.tallyConnection || {}
    )

    if (!deal) return null

    // Fetch line items & quote approval metadata
    useEffect(() => {
        if (!deal?.id || !erpUnlocked) return
        let mounted = true
        const fetchItems = async () => {
            try {
                const res = await tallyAPI.getDealQuoteSummary(deal.id)
                if (mounted) {
                    const sum = res?.data || res || {}
                    if (Array.isArray(sum.lineItems)) {
                        setLineItems(sum.lineItems)
                    } else {
                        const fallback = await tallyAPI.getDealLineItems(deal.id)
                        const items = fallback?.data || fallback || []
                        if (mounted) setLineItems(Array.isArray(items) ? items : [])
                    }
                    setQuoteMeta({
                        quoteVersion: sum.quoteVersion || deal?.quoteVersion || 1,
                        quoteStatus: sum.quoteStatus || deal?.quoteStatus || 'DRAFT',
                        quoteApprovedBy: sum.quoteApprovedBy || deal?.quoteApprovedBy || null,
                        quoteApprovalChannel: sum.quoteApprovalChannel || deal?.quoteApprovalChannel || null,
                    })
                }
            } catch (_) {}
        }
        fetchItems()

        const handleQuoteSaved = (e) => {
            if (e?.detail?.dealId === deal?.id) {
                fetchItems()
            }
        }
        window.addEventListener('crm-quote-saved', handleQuoteSaved)
        return () => {
            mounted = false
            window.removeEventListener('crm-quote-saved', handleQuoteSaved)
        }
    }, [deal?.id, erpUnlocked])

    const hasLineItems = (Array.isArray(lineItems) && lineItems.length > 0)
        || (Array.isArray(deal?.lineItems) && deal.lineItems.length > 0)
        || (Array.isArray(deal?.items) && deal.items.length > 0)

    const dealWon = isWonStage(deal.stage, deal?.pipelineId)
    const stageDisplay = getStageLabel(deal.stage, deal?.pipelineId) || deal.stage || 'Open'

    const liveSyncStatus = reduxSync?.tallySyncStatus || deal.tallySyncStatus
    const liveSO = reduxSync?.tallySalesOrderNo ?? deal.tallySalesOrderNo
    const liveDN = reduxSync?.tallyDeliveryNoteNo ?? deal.tallyDeliveryNoteNo
    const liveINV = reduxSync?.tallySalesInvoiceNo ?? deal.tallySalesInvoiceNo
    const currentStatus = (liveSyncStatus || 'NONE').toUpperCase()

    // Real data completion status based on voucher presence and lifecycle states
    const step1Completed = Boolean(liveSO || liveDN || liveINV || ['SALES_ORDER_CREATED', 'DISPATCHED', 'INVOICED'].includes(currentStatus))
    const step2Completed = Boolean(liveDN || liveINV || ['DISPATCHED', 'INVOICED'].includes(currentStatus))
    const step3Completed = Boolean(liveINV || currentStatus === 'INVOICED')

    const isFailed = isConfigured && (currentStatus === 'FAILED' || currentStatus === 'SYNC_FAILED')
    const isQueued = isConfigured && (currentStatus === 'QUEUED' || currentStatus === 'PENDING')

    // Auto-poll when fulfillment is actively queued in SQS
    useEffect(() => {
        if (!isQueued || !deal?.id || !erpUnlocked) return
        let mounted = true
        const timer = setInterval(async () => {
            try {
                const res = await tallyAPI.getDealSyncStatus(deal.id)
                if (mounted && res?.data) {
                    const status = (res.data.tallySyncStatus || '').toUpperCase()
                    if (status && status !== 'QUEUED') {
                        try {
                            profileCache.delete(`${getCachePrefix()}:${deal.id}`)
                        } catch (_) {}

                        dispatch(setDealSyncStatus({
                            dealId: deal.id,
                            tallySyncStatus: res.data.tallySyncStatus,
                            tallySalesOrderNo: res.data.tallySalesOrderNo,
                            tallyDeliveryNoteNo: res.data.tallyDeliveryNoteNo,
                            tallySalesInvoiceNo: res.data.tallySalesInvoiceNo,
                            tallyLastSyncError: res.data.lastSyncError,
                        }))
                        if (onStatusUpdated) onStatusUpdated()
                    }
                }
            } catch (err) {}
        }, 2000)
        return () => {
            mounted = false
            clearInterval(timer)
        }
    }, [isQueued, deal?.id, erpUnlocked, dispatch, onStatusUpdated])

    // Real-time WebSocket deal-sync event listener
    useEffect(() => {
        const handleDealSync = (e) => {
            const detail = e.detail
            if (detail && detail.dealId === deal?.id) {
                try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
                dispatch(setDealSyncStatus({
                    dealId: deal.id,
                    tallySyncStatus: detail.status,
                    tallySalesOrderNo: detail.voucherType === 'SALES_ORDER' ? detail.voucherNumber : liveSO,
                    tallyDeliveryNoteNo: detail.voucherType === 'DELIVERY_NOTE' ? detail.voucherNumber : liveDN,
                    tallySalesInvoiceNo: detail.voucherType === 'SALES_INVOICE' ? detail.voucherNumber : liveINV,
                    tallyLastSyncError: detail.error || null,
                }))
                if (onStatusUpdated) onStatusUpdated()
            }
        }
        window.addEventListener('crm-tally-deal-sync', handleDealSync)
        return () => window.removeEventListener('crm-tally-deal-sync', handleDealSync)
    }, [deal?.id, liveSO, liveDN, liveINV, dispatch, onStatusUpdated])

    // Node statuses:
    const step1Status = step1Completed
        ? 'COMPLETED'
        : (isQueued && !step2Completed && !step3Completed
            ? 'QUEUED'
            : (isFailed
                ? 'FAILED'
                : (!hasLineItems
                    ? 'QUOTE_NEEDED'
                    : (isConfigured ? 'READY' : 'PENDING'))))

    const step2Status = step2Completed
        ? 'COMPLETED'
        : (step1Completed && isQueued && !step3Completed ? 'QUEUED' : (step1Completed && isConfigured ? 'READY' : 'PENDING'))

    const step3Status = step3Completed
        ? 'COMPLETED'
        : (step2Completed && isQueued ? 'QUEUED' : (step2Completed && isConfigured ? 'READY' : 'PENDING'))

    // Handlers for manual stage creation
    const proceedCreateSalesOrder = async () => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await tallyAPI.createSalesOrder(deal.id)
            dispatch(setDealSyncStatus({ dealId: deal.id, tallySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Sales Order enqueued to AWS SQS! It will automatically sync to Tally when your Desktop Bridge connects.')
            } else {
                setActionSuccess('Sales Order enqueued to Tally SQS! Tally Desktop Bridge will reserve stock.')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Create Sales Order failed:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to create Sales Order in Tally')
        } finally {
            setActionLoading(false)
        }
    }

    const handleCreateSalesOrder = () => {
        if (!isConfigured) {
            setActionError('Tally is not configured for your company. Please enter your Tally details in Settings first.')
            return
        }
        if (isConnected && (!deal?.account?.id || !ledgerReady)) {
            setActionError('No Tally ledger found for this Account. Create or link the party ledger above before creating a Sales Order.')
            return
        }
        if (!hasLineItems) {
            setActionError('Please build a quotation with line items first before creating a Sales Order.')
            if (onOpenQuoteTab) onOpenQuoteTab()
            return
        }
        if (!dealWon) {
            setConfirmModal({
                isOpen: true,
                title: 'Deal Not Won Yet',
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to create a Sales Order in Tally before winning this deal?`,
                confirmText: 'Yes, Create Sales Order',
                confirmColor: '#2563eb',
                onConfirm: () => {
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                    proceedCreateSalesOrder()
                }
            })
            return
        }
        proceedCreateSalesOrder()
    }

    const proceedDispatch = async (payload = {}) => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await tallyAPI.dispatchDeal(deal.id, payload)
            dispatch(setDealSyncStatus({ dealId: deal.id, tallySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Delivery Note enqueued to AWS SQS! It will automatically sync to Tally when your Desktop Bridge connects.')
            } else {
                setActionSuccess('Goods marked dispatched! Delivery Note enqueued to Tally SQS.')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Dispatch failed:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to dispatch deal')
        } finally {
            setActionLoading(false)
        }
    }

    const openComplianceModal = (mode) => {
        const overrides = {}
        ;(lineItems || []).forEach(it => {
            overrides[it.itemName] = Number(it.quantity) || 1
        })
        setComplianceModal({
            isOpen: true,
            mode,
            actionDate: new Date().toISOString().slice(0, 10),
            trackingNumber: liveDN || `DN-CRM-${deal.id}`,
            transporterName: deal?.transporterName || '',
            transporterId: deal?.transporterId || '',
            vehicleNumber: deal?.vehicleNumber || '',
            distanceKm: deal?.dispatchDistanceKm || '',
            ewayBillNo: deal?.ewayBillNo || '',
            irn: deal?.einvoiceIrn || '',
            itemQtyOverrides: overrides,
        })
    }

    const handleDispatch = () => {
        if (!isConfigured) {
            setActionError('Tally is not configured for your company. Please enter your Tally details in Settings first.')
            return
        }
        if (pdiBlocked) {
            setActionError(`Pre-Dispatch QC Gate is ${pdiStatus}. Approve PDI QC in Samples & QC tab before creating Delivery Challan.`)
            return
        }
        if (isConnected && (!deal?.account?.id || !ledgerReady)) {
            setActionError('No Tally ledger found for this Account. Create or link the party ledger above before creating a Delivery Challan.')
            return
        }
        if (!dealWon) {
            setConfirmModal({
                isOpen: true,
                title: 'Deal Not Won Yet',
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to generate a Delivery Challan in Tally before winning this deal?`,
                confirmText: 'Continue to Dispatch Details',
                confirmColor: '#8b5cf6',
                onConfirm: () => {
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                    openComplianceModal('DISPATCH')
                }
            })
            return
        }
        openComplianceModal('DISPATCH')
    }

    const proceedInvoice = async (payload = {}) => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await tallyAPI.invoiceDeal(deal.id, payload)
            dispatch(setDealSyncStatus({ dealId: deal.id, tallySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Sales Tax Invoice enqueued to AWS SQS! It will automatically sync to Tally when your Desktop Bridge connects.')
            } else {
                setActionSuccess('Sales Tax Invoice generated and enqueued to Tally SQS!')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Invoicing failed:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to generate invoice')
        } finally {
            setActionLoading(false)
        }
    }

    const handleInvoice = () => {
        if (!isConfigured) {
            setActionError('Tally is not configured for your company. Please enter your Tally details in Settings first.')
            return
        }
        if (pdiBlocked) {
            setActionError(`Pre-Dispatch QC Gate is ${pdiStatus}. Approve PDI QC before generating Sales Tax Invoice.`)
            return
        }
        if (isConnected && (!deal?.account?.id || !ledgerReady)) {
            setActionError('No Tally ledger found for this Account. Create or link the party ledger above before generating a Sales Tax Invoice.')
            return
        }
        if (!dealWon) {
            setConfirmModal({
                isOpen: true,
                title: 'Deal Not Won Yet',
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to generate a Sales Invoice in Tally before winning this deal?`,
                confirmText: 'Continue to Invoice Details',
                confirmColor: '#10b981',
                onConfirm: () => {
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                    openComplianceModal('INVOICE')
                }
            })
            return
        }
        openComplianceModal('INVOICE')
    }

    const submitComplianceModal = (e) => {
        e.preventDefault()
        const m = complianceModal
        setComplianceModal(prev => ({ ...prev, isOpen: false }))
        if (m.mode === 'DISPATCH') {
            const itemsPayload = (lineItems || []).map(it => ({
                itemName: it.itemName,
                dispatchQuantity: Number(m.itemQtyOverrides?.[it.itemName] ?? it.quantity) || 1,
                godownName: it.godownName || 'Main Location',
            }))
            proceedDispatch({
                dispatchDate: m.actionDate || null,
                trackingNumber: m.trackingNumber?.trim() || null,
                transporterName: m.transporterName?.trim() || null,
                transporterId: m.transporterId?.trim() || null,
                vehicleNumber: m.vehicleNumber?.trim() || null,
                distanceKm: m.distanceKm !== '' ? Number(m.distanceKm) : null,
                ewayBillNo: m.ewayBillNo?.trim() || null,
                items: itemsPayload,
            })
        } else {
            proceedInvoice({
                invoiceDate: m.actionDate || null,
                trackingNumber: m.trackingNumber?.trim() || null,
                transporterName: m.transporterName?.trim() || null,
                transporterId: m.transporterId?.trim() || null,
                vehicleNumber: m.vehicleNumber?.trim() || null,
                distanceKm: m.distanceKm !== '' ? Number(m.distanceKm) : null,
                ewayBillNo: m.ewayBillNo?.trim() || null,
                irn: m.irn?.trim() || null,
            })
        }
    }

    const openStepDoc = (docType, initialTab = 'preview') => {
        if (!pdfUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'PDF & Excel Reports')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        if (!erpUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        setDocModal({ isOpen: true, docType, initialTab })
    }

    const handleRetry = async () => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await tallyAPI.retryDealSync(deal.id)
            dispatch(setDealSyncStatus({ dealId: deal.id, tallySyncStatus: 'QUEUED', tallyLastSyncError: null }))
            setActionSuccess('Retry submitted! Voucher re-enqueued to SQS.')
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Retry failed:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to retry sync')
        } finally {
            setActionLoading(false)
        }
    }

    const renderStepNode = (stepNumber, title, subtext, status, testId, docType) => {
        const isCompleted = status === 'COMPLETED'
        const isNodeQueued = status === 'QUEUED'
        const isReady = status === 'READY'
        const isNodeFailed = status === 'FAILED'
        const isQuoteNeeded = status === 'QUOTE_NEEDED'

        let nodeBg = T.surfaceHigh
        let nodeColor = T.textMuted
        let borderColor = T.borderSubtle

        if (isCompleted) {
            nodeBg = 'rgba(16, 185, 129, 0.15)'
            nodeColor = '#10b981'
            borderColor = 'rgba(16, 185, 129, 0.4)'
        } else if (isNodeQueued) {
            nodeBg = 'rgba(245, 158, 11, 0.15)'
            nodeColor = '#f59e0b'
            borderColor = 'rgba(245, 158, 11, 0.4)'
        } else if (isQuoteNeeded) {
            nodeBg = 'rgba(245, 158, 11, 0.12)'
            nodeColor = '#d97706'
            borderColor = 'rgba(245, 158, 11, 0.4)'
        } else if (isReady) {
            nodeBg = 'rgba(99, 102, 241, 0.15)'
            nodeColor = '#6366f1'
            borderColor = 'rgba(99, 102, 241, 0.4)'
        } else if (isNodeFailed) {
            nodeBg = T.errorDim
            nodeColor = T.error
            borderColor = T.error + '40'
        }

        return (
            <div data-testid={testId} className="flex-1 flex flex-col items-center text-center relative z-10 px-1">
                <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs border-2 transition-all ${
                        isNodeQueued ? 'ring-4 ring-amber-500/20 shadow-md scale-105' : ''
                    } ${isReady ? 'ring-4 ring-indigo-500/20 shadow-sm scale-105' : ''} ${
                        isQuoteNeeded ? 'ring-4 ring-amber-500/15 shadow-sm' : ''
                    }`}
                    style={{ background: nodeBg, color: nodeColor, borderColor: borderColor }}
                >
                    {isCompleted ? (
                        <AppIcon name="check" className="text-[16px]" />
                    ) : isNodeQueued ? (
                        <AppIcon name="sync" className="text-[16px] animate-spin" />
                    ) : (
                        <span>{stepNumber}</span>
                    )}
                </div>

                <p className="text-xs font-bold mt-2 truncate w-full" style={{ color: T.textPrimary }}>{title}</p>
                <p className="text-[10px] mt-0.5 max-w-[130px] truncate font-mono font-medium" style={{ color: isCompleted ? '#10b981' : (isQuoteNeeded ? '#d97706' : T.textMuted) }} title={subtext}>
                    {subtext}
                </p>

                <span
                    className={`inline-block mt-1 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        isCompleted
                            ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                            : isNodeQueued
                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30 animate-pulse'
                            : isQuoteNeeded
                            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                            : isReady
                            ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                            : isNodeFailed
                            ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            : ''
                    }`}
                    style={status === 'PENDING' ? { background: T.surfaceRaised, color: T.textMuted, borderColor: T.borderSubtle } : {}}
                >
                    {status === 'QUEUED' ? 'Queued in SQS' : (status === 'QUOTE_NEEDED' ? 'Quote Needed' : status)}
                </span>

                {isCompleted && docType && (
                    <div
                        className="inline-flex items-center mt-2 rounded-lg border shadow-xs overflow-hidden divide-x"
                        style={{
                            background: T.surfaceRaised,
                            borderColor: T.borderSubtle,
                            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
                        }}
                    >
                        <button
                            type="button"
                            data-testid={`tally-preview-${docType.toLowerCase()}-btn`}
                            onClick={() => openStepDoc(docType, 'preview')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                            style={{ color: T.textPrimary }}
                            title="Preview & Download PDF"
                        >
                            <AppIcon name="visibility" className="text-[13px]" style={{ color: T.textMuted }} />
                            <span>PDF</span>
                        </button>
                        <button
                            type="button"
                            data-testid={`tally-send-${docType.toLowerCase()}-btn`}
                            onClick={() => openStepDoc(docType, 'send')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer hover:bg-indigo-500/10"
                            style={{ color: T.primary, borderColor: T.borderSubtle }}
                            title="Send to Customer (Email / WhatsApp)"
                        >
                            <AppIcon name="send" className="text-[13px]" />
                            <span>Send</span>
                        </button>
                    </div>
                )}
            </div>
        )
    }

    // Dynamic progress bar calculation
    let progressWidth = '0%'
    if (step3Completed) {
        progressWidth = '100%'
    } else if (step2Completed) {
        progressWidth = step3Status === 'QUEUED' ? '82%' : '66%'
    } else if (step1Completed) {
        progressWidth = step2Status === 'QUEUED' ? '48%' : '33%'
    } else if (step1Status === 'QUEUED') {
        progressWidth = '15%'
    }

    const handleSubmitManualApproval = async (e) => {
        e.preventDefault()
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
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
            })
            setApprovalModal(p => ({ ...p, isOpen: false }))
            window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal.id } }))
            if (approvalModal.createSoAfter) {
                await proceedCreateSalesOrder()
            } else {
                setActionSuccess(`Quote v${sum.quoteVersion || quoteMeta.quoteVersion} manually approved (${approvalModal.channel.replace('_', ' ')}). Ready for Sales Order!`)
                if (onStatusUpdated) onStatusUpdated()
            }
        } catch (err) {
            setActionError(err?.response?.data?.message || err?.message || 'Failed to approve quotation')
        } finally {
            setActionLoading(false)
        }
    }

    return (
        <div
            data-testid="tally-fulfillment-stepper"
            className="p-5 rounded-2xl border shadow-sm flex flex-col gap-4"
            style={{ background: T.surface, borderColor: T.border }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: T.primaryDim, color: T.primary }}>
                        <AppIcon name="local_shipping" className="text-[16px]" />
                    </div>
                    <div>
                        <h4 className="text-sm font-bold tracking-tight" style={{ color: T.textPrimary }}>TallyPrime Order-to-Cash Fulfillment</h4>
                    </div>
                    {hasLineItems && (
                        <span
                            data-testid="stepper-quote-status-pill"
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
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
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    {hasLineItems && quoteMeta.quoteStatus !== 'APPROVED' && !step1Completed && (
                        <button
                            type="button"
                            data-testid="stepper-approve-quote-btn"
                            onClick={() => setApprovalModal(p => ({ ...p, isOpen: true, createSoAfter: false }))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer hover:opacity-90"
                            style={{ background: 'rgba(16, 185, 129, 0.1)', borderColor: 'rgba(16, 185, 129, 0.3)', color: '#059669' }}
                            title="Record customer approval (Call / Sign-off)"
                        >
                            <AppIcon name="verified" className="text-[13px]" />
                            Approve on Call
                        </button>
                    )}
                    {isFailed && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold" style={{ background: T.errorDim, color: T.error }}>
                            Sync Error
                        </span>
                    )}
                </div>
            </div>

            {/* Stepper Nodes & Dynamic Illuminated Progress Bar */}
            <div className="relative flex items-start justify-between py-2">
                {/* Background Track */}
                <div className="absolute top-6 left-12 right-12 h-1 rounded-full z-0 overflow-hidden" style={{ background: T.borderSubtle }}>
                    {/* Glowing Progress Fill */}
                    <div
                        className="h-full rounded-full transition-all duration-500 ease-out"
                        style={{
                            width: progressWidth,
                            background: 'linear-gradient(90deg, #10b981 0%, #3b82f6 50%, #8b5cf6 100%)',
                            boxShadow: '0 0 10px rgba(16, 185, 129, 0.5)',
                        }}
                    />
                </div>

                {/* Step 1 */}
                {renderStepNode(
                    1,
                    '1. Sales Order',
                    liveSO || (step1Completed ? 'SO Created' : (!hasLineItems ? 'Quote Required' : 'Stock Reserved')),
                    step1Status,
                    'stepper-step-sales-order',
                    'SALES_ORDER'
                )}

                {/* Step 2 */}
                {renderStepNode(
                    2,
                    '2. Delivery Note',
                    liveDN || (step2Completed ? 'Challan Dispatched' : 'Warehouse Dispatch'),
                    step2Status,
                    'stepper-step-dispatched',
                    'DELIVERY_NOTE'
                )}

                {/* Step 3 */}
                {renderStepNode(
                    3,
                    '3. Sales Invoice',
                    liveINV || (step3Completed ? 'Invoice Synced' : 'Tax Invoice & Dues'),
                    step3Status,
                    'stepper-step-invoiced',
                    'SALES_INVOICE'
                )}
            </div>

            {/* Error banner: Only show RED notice with Retry Sync when sync has failed in Tally */}
            {(actionError || isFailed) && (
                <div className="p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 shadow-sm" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                    <div className="flex items-start gap-2.5">
                        <AppIcon name="error" className="text-[18px] shrink-0 mt-0.5" />
                        <div>
                            <p className="font-bold">TallyPrime Sync Notice</p>
                            <p className="mt-0.5 font-mono text-[11px] leading-relaxed opacity-95">
                                {formatTallyError(actionError || reduxSync?.tallyLastSyncError || deal.tallyLastSyncError)}
                            </p>
                        </div>
                    </div>
                    {isFailed && (
                        <button
                            type="button"
                            data-testid="tally-retry-btn"
                            onClick={handleRetry}
                            disabled={actionLoading}
                            className="px-3 py-1.5 rounded-lg text-white font-bold text-xs transition cursor-pointer shrink-0 shadow-sm"
                            style={{ background: T.error }}
                        >
                            {actionLoading ? 'Retrying...' : 'Retry Sync'}
                        </button>
                    )}
                </div>
            )}

            {/* Amber warning notice when queued in SQS while Tally Bridge is offline */}
            {isQueued && !isConnected && (
                <div className="p-3.5 rounded-xl border text-xs flex items-center gap-3 shadow-sm" style={{ background: 'rgba(245, 158, 11, 0.1)', borderColor: 'rgba(245, 158, 11, 0.3)', color: '#d97706' }}>
                    <AppIcon name="sync" className="text-[20px] shrink-0 text-amber-500 animate-spin" />
                    <div>
                        <p className="font-bold text-amber-500">Voucher Queued in SQS (Tally Offline)</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                            Tally Desktop Bridge is currently offline. Your voucher has been enqueued to AWS SQS and will automatically push into TallyPrime as soon as your bridge agent connects.
                        </p>
                    </div>
                </div>
            )}

            {actionSuccess && (
                <div className="p-3 rounded-lg border text-xs flex items-center gap-2" style={{ background: T.successDim, borderColor: T.success + '40', color: T.success }}>
                    <AppIcon name="check_circle" className="text-[16px]" />
                    <span>{actionSuccess}</span>
                </div>
            )}

            {/* Tally Party Ledger Check / Create Ledger directly */}
            {isConfigured && isConnected && (
                <ErpAccountLedgerBanner
                    accountId={deal?.account?.id}
                    account={deal?.account}
                    provider="TALLY_PRIME"
                    compact
                    onLedgerStatusChange={(data) => setLedgerReady(Boolean(data?.ledgerExists))}
                />
            )}

            <PdiQcBanner deal={deal} samplingUnlocked={samplingUnlocked} onQcUpdated={onStatusUpdated} />

            {/* Stage-by-Stage Manual Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t" style={{ borderColor: T.borderSubtle }}>
                {!isConfigured ? (
                    <div className="flex flex-wrap items-center justify-between w-full p-3 rounded-xl border text-xs gap-3" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <div className="flex items-center gap-2" style={{ color: T.textSecondary }}>
                            <AppIcon name="settings_suggest" className="text-[18px]" style={{ color: T.textMuted }} />
                            <span>Tally is not configured for your company. Configure your Tally details in Settings to enable Order-to-Cash sync.</span>
                        </div>
                        <a
                            href="/settings"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white font-bold text-xs transition cursor-pointer"
                            style={{ background: T.primary }}
                        >
                            <AppIcon name="settings" className="text-[14px]" />
                            Configure Tally
                        </a>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-2 text-xs" style={{ color: isConnected ? '#10b981' : T.textMuted }}>
                            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                            <span>{isConnected ? `Connected to ${tallyCompanyName || 'Tally'}` : 'Tally Desktop Bridge Offline (Queuing to SQS Active)'}</span>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                            {/* Step 1 Action: Create Sales Order manually or Build Quote First */}
                            {!step1Completed && (
                                !hasLineItems ? (
                                    <button
                                        type="button"
                                        data-testid="tally-build-quote-btn"
                                        onClick={() => {
                                            if (onOpenQuoteTab) onOpenQuoteTab()
                                        }}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer hover:opacity-95"
                                        style={{ background: '#d97706' }}
                                    >
                                        <AppIcon name="receipt_long" className="text-[16px]" />
                                        <span>Build Quote First</span>
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        data-testid="tally-create-so-btn"
                                        onClick={handleCreateSalesOrder}
                                        disabled={actionLoading || step1Status === 'QUEUED'}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                        style={{ background: '#2563eb' }}
                                    >
                                        <AppIcon name={step1Status === 'QUEUED' ? 'sync' : 'receipt_long'} className={`text-[16px] ${step1Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                        {step1Status === 'QUEUED'
                                            ? (!isConnected ? 'Queued in SQS (Waiting for Tally...)' : 'Sales Order Syncing...')
                                            : (actionLoading ? 'Enqueuing Sales Order...' : '1. Create Sales Order (Tally)')}
                                    </button>
                                )
                            )}

                            {/* Step 2 Action: Dispatch Goods / Delivery Challan */}
                            {step1Completed && !step2Completed && (
                                <button
                                    type="button"
                                    data-testid="tally-dispatch-btn"
                                    onClick={handleDispatch}
                                    disabled={actionLoading || step2Status === 'QUEUED'}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: '#8b5cf6' }}
                                >
                                    <AppIcon name={step2Status === 'QUEUED' ? 'sync' : 'local_shipping'} className={`text-[16px] ${step2Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                    {step2Status === 'QUEUED'
                                        ? (!isConnected ? 'Queued in SQS (Waiting for Tally...)' : 'Delivery Note Syncing...')
                                        : (actionLoading ? 'Dispatching...' : '2. Dispatch Goods (Delivery Note)')}
                                </button>
                            )}

                            {/* Step 3 Action: Generate Sales Tax Invoice */}
                            {step2Completed && !step3Completed && (
                                <button
                                    type="button"
                                    data-testid="tally-invoice-btn"
                                    onClick={handleInvoice}
                                    disabled={actionLoading || step3Status === 'QUEUED'}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: '#10b981' }}
                                >
                                    <AppIcon name={step3Status === 'QUEUED' ? 'sync' : 'point_of_sale'} className={`text-[16px] ${step3Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                    {step3Status === 'QUEUED'
                                        ? (!isConnected ? 'Queued in SQS (Waiting for Tally...)' : 'Sales Invoice Syncing...')
                                        : (actionLoading ? 'Invoicing...' : '3. Generate Sales Tax Invoice')}
                                </button>
                            )}

                            {/* All Steps Completed Notice */}
                            {step3Completed && (
                                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-500 py-1">
                                    <AppIcon name="verified" className="text-[18px]" />
                                    <span>Order-to-Cash Complete: All Vouchers Synced to Tally</span>
                                </div>
                            )}

                            {/* Retry action if failed */}
                            {isFailed && !actionError && (
                                <button
                                    type="button"
                                    data-testid="tally-retry-btn"
                                    onClick={handleRetry}
                                    disabled={actionLoading}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: T.error }}
                                >
                                    <AppIcon name="refresh" className="text-[16px]" />
                                    {actionLoading ? 'Retrying...' : 'Retry Tally Sync'}
                                </button>
                            )}
                        </div>
                    </>
                )}
            </div>

            {/* Non-won Deal Confirmation Modal */}
            <ConfirmModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                confirmText={confirmModal.confirmText}
                confirmColor={confirmModal.confirmColor}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
            />

            {/* Dispatch & B2B Compliance Modal */}
            {complianceModal.isOpen && (
                <div className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <form
                        onSubmit={submitComplianceModal}
                        data-testid="tally-compliance-modal"
                        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: T.borderSubtle }}>
                            <h3 className="text-sm font-black">
                                {complianceModal.mode === 'DISPATCH' ? 'Delivery Challan & Dispatch Compliance' : 'Sales Tax Invoice & e-Way / e-Invoice Details'}
                            </h3>
                            <button type="button" onClick={() => setComplianceModal(p => ({ ...p, isOpen: false }))} className="p-1 cursor-pointer" style={{ color: T.textMuted }}>
                                <AppIcon name="close" className="text-[18px]" />
                            </button>
                        </div>

                        {(Number(deal?.amount) || 0) >= 50000 && (
                            <div className="p-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-2" style={{ background: 'rgba(245, 158, 11, 0.1)', borderColor: 'rgba(245, 158, 11, 0.3)', color: '#d97706' }}>
                                <AppIcon name="verified_user" className="text-[16px]" />
                                <span>Deal value exceeds ₹50,000 — e-Way Bill, Vehicle No., and Distance (km) recommended for B2B compliance.</span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>
                                    {complianceModal.mode === 'DISPATCH' ? 'Dispatch Date' : 'Invoice Date'}
                                </label>
                                <input
                                    type="date"
                                    value={complianceModal.actionDate}
                                    onChange={e => setComplianceModal(p => ({ ...p, actionDate: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Tracking / Challan No.</label>
                                <input
                                    type="text"
                                    value={complianceModal.trackingNumber}
                                    onChange={e => setComplianceModal(p => ({ ...p, trackingNumber: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Transporter Name</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Blue Dart / VRL Logistics"
                                    value={complianceModal.transporterName}
                                    onChange={e => setComplianceModal(p => ({ ...p, transporterName: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Vehicle Number</label>
                                <input
                                    type="text"
                                    placeholder="e.g. MH12AB1234"
                                    value={complianceModal.vehicleNumber}
                                    onChange={e => setComplianceModal(p => ({ ...p, vehicleNumber: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Distance (km)</label>
                                <input
                                    type="number"
                                    min="0"
                                    placeholder="e.g. 120"
                                    value={complianceModal.distanceKm}
                                    onChange={e => setComplianceModal(p => ({ ...p, distanceKm: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>e-Way Bill No. (Optional)</label>
                                <input
                                    type="text"
                                    placeholder="12-digit e-Way Bill No."
                                    value={complianceModal.ewayBillNo}
                                    onChange={e => setComplianceModal(p => ({ ...p, ewayBillNo: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        </div>

                        {complianceModal.mode === 'INVOICE' && (
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>e-Invoice IRN (Optional)</label>
                                <input
                                    type="text"
                                    placeholder="64-character GST Invoice Reference Number"
                                    value={complianceModal.irn}
                                    onChange={e => setComplianceModal(p => ({ ...p, irn: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        )}

                        {complianceModal.mode === 'DISPATCH' && Array.isArray(lineItems) && lineItems.length > 0 && (
                            <div className="border rounded-xl p-2.5 flex flex-col gap-2" style={{ borderColor: T.borderSubtle, background: T.surfaceRaised }}>
                                <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Dispatch Quantities (Partial Dispatch Supported)</p>
                                {lineItems.map(it => (
                                    <div key={it.id || it.itemName} className="flex items-center justify-between gap-2 text-xs">
                                        <span className="truncate font-semibold">{it.itemName}</span>
                                        <input
                                            type="number"
                                            min="0.01"
                                            step="0.01"
                                            value={complianceModal.itemQtyOverrides?.[it.itemName] ?? it.quantity}
                                            onChange={e => setComplianceModal(p => ({
                                                ...p,
                                                itemQtyOverrides: { ...p.itemQtyOverrides, [it.itemName]: e.target.value }
                                            }))}
                                            className="w-24 px-2 py-1 rounded-lg border text-right text-xs"
                                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                            <button
                                type="button"
                                onClick={() => setComplianceModal(p => ({ ...p, isOpen: false }))}
                                className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                                style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                data-testid="tally-compliance-submit-btn"
                                className="px-5 py-2 rounded-xl text-white text-xs font-black cursor-pointer"
                                style={{ background: complianceModal.mode === 'DISPATCH' ? '#8b5cf6' : '#10b981' }}
                            >
                                {complianceModal.mode === 'DISPATCH' ? 'Enqueue Delivery Note' : 'Enqueue Sales Invoice'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <DealDocumentPreviewModal
                isOpen={docModal.isOpen}
                onClose={() => setDocModal(prev => ({ ...prev, isOpen: false }))}
                deal={deal}
                docType={docModal.docType}
                initialTab={docModal.initialTab}
                onSent={() => { if (onStatusUpdated) onStatusUpdated() }}
            />

            {/* Manual Quote Approval (Phone Call / Sign-off) Modal */}
            {approvalModal.isOpen && (
                <div className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <form
                        onSubmit={handleSubmitManualApproval}
                        data-testid="quote-approval-modal"
                        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl flex flex-col gap-3.5"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: T.borderSubtle }}>
                            <div className="flex items-center gap-2">
                                <AppIcon name="verified" className="text-[18px] text-emerald-500" />
                                <h3 className="text-sm font-bold">Approve Quote v{quoteMeta.quoteVersion || 1}</h3>
                            </div>
                            <button type="button" onClick={() => setApprovalModal(p => ({ ...p, isOpen: false }))} className="p-1 cursor-pointer" style={{ color: T.textMuted }}>
                                <AppIcon name="close" className="text-[18px]" />
                            </button>
                        </div>

                        <p className="text-xs leading-relaxed" style={{ color: T.textMuted }}>
                            Confirm customer approval (for instance after a confirmation call or quote revision) before building Tally Sales Orders, Delivery Notes & Invoices.
                        </p>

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
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Confirmed By (Customer Contact)</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Rajesh Sharma (Purchase Head)"
                                    value={approvalModal.approvedBy}
                                    onChange={e => setApprovalModal(p => ({ ...p, approvedBy: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Call / Revision Notes (Optional)</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Agreed on 5% extra discount on valve order"
                                    value={approvalModal.note}
                                    onChange={e => setApprovalModal(p => ({ ...p, note: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                            <button
                                type="button"
                                onClick={() => setApprovalModal(p => ({ ...p, isOpen: false }))}
                                className="px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
                                style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                data-testid="quote-approval-submit-btn"
                                disabled={actionLoading}
                                className="px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: '#059669' }}
                            >
                                {actionLoading ? 'Approving...' : 'Mark Approved'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}
