import React, { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import busyAPI from '../../api/busy'
import { formatBusyError } from '../../utils/busyGstUtils'
import { setDealSyncStatus } from '../../store/dealsSlice'
import { profileCache, getCachePrefix } from '../../utils/cacheUtils'
import { T } from '../../constants/theme'
import ConfirmModal from '../ui/ConfirmModal'
import DealDocumentPreviewModal from './DealDocumentPreviewModal'
import { usePipelineStages } from '../../hooks/usePipelineStages'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'
import PdiQcBanner from './PdiQcBanner'

/**
 * BusyFulfillmentStepper
 * 3-Stage Order-to-Cash visual progress stepper for BUSY ERP:
 * Stage 1: Sales Order (Order reserved in BUSY)
 * Stage 2: Sale Challan (Goods packed & dispatched from Material Center)
 * Stage 3: Sales Tax Invoice (Official billing & ledger debit in BUSY)
 * 
 * Supports both automatic automation and manual stage-by-stage creation.
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function BusyFulfillmentStepper({ deal, onStatusUpdated, onOpenQuoteTab }) {
    const [actionLoading, setActionLoading] = useState(false)
    const [actionError, setActionError] = useState(null)
    const [actionSuccess, setActionSuccess] = useState(null)
    const [lineItems, setLineItems] = useState([])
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
    const reduxSync = useSelector(state => state.deals?.syncStatuses?.[deal?.id])
    const { isConfigured, isConnected, busyCompanyName } = useSelector(
        state => state.deals?.busyConnection || {}
    )

    if (!deal) return null

    // Fetch line items to verify if quotation is built
    useEffect(() => {
        if (!deal?.id || !erpUnlocked) return
        let mounted = true
        const fetchItems = async () => {
            try {
                const res = await busyAPI.getDealLineItems(deal.id)
                if (mounted) {
                    const items = res?.data || res || []
                    setLineItems(Array.isArray(items) ? items : [])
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

    const liveSyncStatus = reduxSync?.busySyncStatus || deal.busySyncStatus
    const liveSO = reduxSync?.busySalesOrderNo ?? deal.busySalesOrderNo
    const liveDN = reduxSync?.busyDeliveryNoteNo ?? deal.busyDeliveryNoteNo
    const liveINV = reduxSync?.busySalesInvoiceNo ?? deal.busySalesInvoiceNo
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
                const res = await busyAPI.getDealSyncStatus(deal.id)
                if (mounted && res?.data) {
                    const status = (res.data.busySyncStatus || res.data.syncStatus || '').toUpperCase()
                    if (status && status !== 'QUEUED') {
                        try {
                            profileCache.delete(`${getCachePrefix()}:${deal.id}`)
                        } catch (_) {}

                        dispatch(setDealSyncStatus({
                            dealId: deal.id,
                            busySyncStatus: res.data.busySyncStatus || res.data.syncStatus,
                            busySalesOrderNo: res.data.busySalesOrderNo || res.data.salesOrderNo,
                            busyDeliveryNoteNo: res.data.busyDeliveryNoteNo || res.data.deliveryNoteNo,
                            busySalesInvoiceNo: res.data.busySalesInvoiceNo || res.data.salesInvoiceNo,
                            busyLastSyncError: res.data.lastSyncError,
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
                    busySyncStatus: detail.status,
                    busySalesOrderNo: detail.voucherType === 'SALES_ORDER' ? detail.voucherNumber : liveSO,
                    busyDeliveryNoteNo: (detail.voucherType === 'DELIVERY_NOTE' || detail.voucherType === 'SALE_CHALLAN') ? detail.voucherNumber : liveDN,
                    busySalesInvoiceNo: detail.voucherType === 'SALES_INVOICE' ? detail.voucherNumber : liveINV,
                    busyLastSyncError: detail.error || null,
                }))
                if (onStatusUpdated) onStatusUpdated()
            }
        }
        window.addEventListener('crm-busy-deal-sync', handleDealSync)
        return () => window.removeEventListener('crm-busy-deal-sync', handleDealSync)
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
            await busyAPI.createSalesOrder(deal.id)
            dispatch(setDealSyncStatus({ dealId: deal.id, busySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Sales Order enqueued to AWS SQS! It will automatically sync to BUSY when your Desktop Bridge connects on Port 981.')
            } else {
                setActionSuccess('Sales Order enqueued to BUSY SQS! BUSY Desktop Bridge will reserve stock.')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Create Sales Order failed in BUSY:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to create Sales Order in BUSY')
        } finally {
            setActionLoading(false)
        }
    }

    const handleCreateSalesOrder = () => {
        if (!isConfigured) {
            setActionError('BUSY is not configured for your company. Please enter your BUSY details in Settings first.')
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
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to create a Sales Order in BUSY before winning this deal?`,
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

    const proceedDispatch = async () => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await busyAPI.dispatchDeal(deal.id, {})
            dispatch(setDealSyncStatus({ dealId: deal.id, busySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Sale Challan enqueued to AWS SQS! It will automatically sync to BUSY when your Desktop Bridge connects on Port 981.')
            } else {
                setActionSuccess('Goods marked dispatched! Sale Challan enqueued to BUSY SQS.')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Dispatch failed in BUSY:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to dispatch deal')
        } finally {
            setActionLoading(false)
        }
    }

    const handleDispatch = () => {
        if (!isConfigured) {
            setActionError('BUSY is not configured for your company. Please enter your BUSY details in Settings first.')
            return
        }
        if (pdiBlocked) {
            setActionError(`Pre-Dispatch QC Gate is ${pdiStatus}. Approve PDI QC in Samples & QC tab before dispatching.`)
            return
        }
        if (!dealWon) {
            setConfirmModal({
                isOpen: true,
                title: 'Deal Not Won Yet',
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to generate a Sale Challan in BUSY before winning this deal?`,
                confirmText: 'Yes, Dispatch Goods',
                confirmColor: '#8b5cf6',
                onConfirm: () => {
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                    proceedDispatch()
                }
            })
            return
        }
        proceedDispatch()
    }

    const proceedInvoice = async () => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await busyAPI.invoiceDeal(deal.id, {})
            dispatch(setDealSyncStatus({ dealId: deal.id, busySyncStatus: 'QUEUED' }))
            if (!isConnected) {
                setActionSuccess('Sales Tax Invoice enqueued to AWS SQS! It will automatically sync to BUSY when your Desktop Bridge connects on Port 981.')
            } else {
                setActionSuccess('Sales Tax Invoice generated and enqueued to BUSY SQS!')
            }
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Invoicing failed in BUSY:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to generate invoice in BUSY')
        } finally {
            setActionLoading(false)
        }
    }

    const handleInvoice = () => {
        if (!isConfigured) {
            setActionError('BUSY is not configured for your company. Please enter your BUSY details in Settings first.')
            return
        }
        if (pdiBlocked) {
            setActionError(`Pre-Dispatch QC Gate is ${pdiStatus}. Approve PDI QC before generating Sales Tax Invoice.`)
            return
        }
        if (!dealWon) {
            setConfirmModal({
                isOpen: true,
                title: 'Deal Not Won Yet',
                message: `This deal is currently in "${stageDisplay}" stage (not Closed Won). Are you sure you still want to generate a Sales Invoice in BUSY before winning this deal?`,
                confirmText: 'Yes, Generate Invoice',
                confirmColor: '#10b981',
                onConfirm: () => {
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                    proceedInvoice()
                }
            })
            return
        }
        proceedInvoice()
    }

    const handleRetry = async () => {
        setActionLoading(true)
        setActionError(null)
        setActionSuccess(null)
        try {
            try { profileCache.delete(`${getCachePrefix()}:${deal.id}`) } catch (_) {}
            await busyAPI.retryDealSync(deal.id)
            dispatch(setDealSyncStatus({ dealId: deal.id, busySyncStatus: 'QUEUED', busyLastSyncError: null }))
            setActionSuccess('Retry submitted! Voucher re-enqueued to BUSY SQS.')
            if (onStatusUpdated) onStatusUpdated()
        } catch (err) {
            console.error('Retry failed:', err)
            setActionError(err?.response?.data?.message || err?.message || 'Failed to retry sync in BUSY')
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
                            onClick={() => openStepDoc(docType, 'preview')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                            style={{ color: T.textPrimary }}
                        >
                            <AppIcon name="visibility" className="text-[13px]" style={{ color: T.textMuted }} />
                            <span>PDF</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => openStepDoc(docType, 'send')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer hover:bg-indigo-500/10"
                            style={{ color: T.primary, borderColor: T.borderSubtle }}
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

    return (
        <div
            data-testid="busy-fulfillment-stepper"
            className="p-5 rounded-2xl border shadow-sm flex flex-col gap-4"
            style={{ background: T.surface, borderColor: T.border }}
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <AppIcon name="local_shipping" className="text-[20px]" style={{ color: T.primary }} />
                    <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>BUSY ERP Order-to-Cash Fulfillment</h4>
                </div>
                {isFailed && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold" style={{ background: T.errorDim, color: T.error }}>
                        Sync Error
                    </span>
                )}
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
                    '2. Sale Challan',
                    liveDN || (step2Completed ? 'Challan Dispatched' : 'Material Center Dispatch'),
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

            {/* Error banner: Only show RED notice with Retry Sync when sync has failed in BUSY */}
            {(actionError || isFailed) && (
                <div className="p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 shadow-sm" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                    <div className="flex items-start gap-2.5">
                        <AppIcon name="error" className="text-[18px] shrink-0 mt-0.5" />
                        <div>
                            <p className="font-bold">BUSY ERP Sync Notice</p>
                            <p className="mt-0.5 font-mono text-[11px] leading-relaxed opacity-95">
                                {formatBusyError(actionError || reduxSync?.busyLastSyncError || deal.busyLastSyncError)}
                            </p>
                        </div>
                    </div>
                    {isFailed && (
                        <button
                            type="button"
                            data-testid="busy-retry-btn"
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

            {/* Amber warning notice when queued in SQS while BUSY Bridge is offline */}
            {isQueued && !isConnected && (
                <div className="p-3.5 rounded-xl border text-xs flex items-center gap-3 shadow-sm" style={{ background: 'rgba(245, 158, 11, 0.1)', borderColor: 'rgba(245, 158, 11, 0.3)', color: '#d97706' }}>
                    <AppIcon name="sync" className="text-[20px] shrink-0 text-amber-500 animate-spin" />
                    <div>
                        <p className="font-bold text-amber-500">Voucher Queued in SQS (BUSY Offline)</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                            BUSY Desktop Bridge is currently offline on Port 981. Your voucher has been enqueued to AWS SQS and will automatically push into BUSY ERP as soon as your bridge agent connects.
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

            <PdiQcBanner deal={deal} samplingUnlocked={samplingUnlocked} onQcUpdated={onStatusUpdated} />

            {/* Stage-by-Stage Manual Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t" style={{ borderColor: T.borderSubtle }}>
                {!isConfigured ? (
                    <div className="flex flex-wrap items-center justify-between w-full p-3 rounded-xl border text-xs gap-3" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <div className="flex items-center gap-2" style={{ color: T.textSecondary }}>
                            <AppIcon name="settings_suggest" className="text-[18px]" style={{ color: T.textMuted }} />
                            <span>BUSY is not configured for your company. Configure your BUSY details in Settings to enable Order-to-Cash sync.</span>
                        </div>
                        <a
                            href="/settings?tab=erp"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white font-bold text-xs transition cursor-pointer"
                            style={{ background: T.primary }}
                        >
                            <AppIcon name="settings" className="text-[14px]" />
                            Configure BUSY
                        </a>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-2 text-xs" style={{ color: isConnected ? '#10b981' : T.textMuted }}>
                            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                            <span>{isConnected ? `Connected to ${busyCompanyName || 'BUSY ERP'}` : 'BUSY Desktop Bridge Offline (Port 981 - Queuing to SQS Active)'}</span>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                            {/* Step 1 Action: Create Sales Order manually or Build Quote First */}
                            {!step1Completed && (
                                !hasLineItems ? (
                                    <button
                                        type="button"
                                        data-testid="busy-build-quote-btn"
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
                                        data-testid="busy-create-so-btn"
                                        onClick={handleCreateSalesOrder}
                                        disabled={actionLoading || step1Status === 'QUEUED'}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                        style={{ background: '#2563eb' }}
                                    >
                                        <AppIcon name={step1Status === 'QUEUED' ? 'sync' : 'receipt_long'} className={`text-[16px] ${step1Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                        {step1Status === 'QUEUED'
                                            ? (!isConnected ? 'Queued in SQS (Waiting for BUSY...)' : 'Sales Order Syncing...')
                                            : (actionLoading ? 'Enqueuing Sales Order...' : '1. Create Sales Order (BUSY)')}
                                    </button>
                                )
                            )}

                            {/* Step 2 Action: Dispatch Goods / Sale Challan */}
                            {step1Completed && !step2Completed && (
                                <button
                                    type="button"
                                    data-testid="busy-dispatch-btn"
                                    onClick={handleDispatch}
                                    disabled={actionLoading || step2Status === 'QUEUED'}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: '#8b5cf6' }}
                                >
                                    <AppIcon name={step2Status === 'QUEUED' ? 'sync' : 'local_shipping'} className={`text-[16px] ${step2Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                    {step2Status === 'QUEUED'
                                        ? (!isConnected ? 'Queued in SQS (Waiting for BUSY...)' : 'Sale Challan Syncing...')
                                        : (actionLoading ? 'Dispatching...' : '2. Dispatch Goods (Sale Challan)')}
                                </button>
                            )}

                            {/* Step 3 Action: Generate Sales Tax Invoice */}
                            {step2Completed && !step3Completed && (
                                <button
                                    type="button"
                                    data-testid="busy-invoice-btn"
                                    onClick={handleInvoice}
                                    disabled={actionLoading || step3Status === 'QUEUED'}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: '#10b981' }}
                                >
                                    <AppIcon name={step3Status === 'QUEUED' ? 'sync' : 'point_of_sale'} className={`text-[16px] ${step3Status === 'QUEUED' ? 'animate-spin' : ''}`} />
                                    {step3Status === 'QUEUED'
                                        ? (!isConnected ? 'Queued in SQS (Waiting for BUSY...)' : 'Sales Invoice Syncing...')
                                        : (actionLoading ? 'Invoicing...' : '3. Generate Sales Tax Invoice')}
                                </button>
                            )}

                            {/* All Steps Completed Notice */}
                            {step3Completed && (
                                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-500 py-1">
                                    <AppIcon name="verified" className="text-[18px]" />
                                    <span>Order-to-Cash Complete: All Vouchers Synced to BUSY</span>
                                </div>
                            )}

                            {/* Retry action if failed */}
                            {isFailed && !actionError && (
                                <button
                                    type="button"
                                    data-testid="busy-retry-btn"
                                    onClick={handleRetry}
                                    disabled={actionLoading}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                                    style={{ background: T.error }}
                                >
                                    <AppIcon name="refresh" className="text-[16px]" />
                                    {actionLoading ? 'Retrying...' : 'Retry BUSY Sync'}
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

            <DealDocumentPreviewModal
                isOpen={docModal.isOpen}
                onClose={() => setDocModal(prev => ({ ...prev, isOpen: false }))}
                deal={deal}
                docType={docModal.docType}
                initialTab={docModal.initialTab}
                onSent={() => { if (onStatusUpdated) onStatusUpdated() }}
            />
        </div>
    )
}
