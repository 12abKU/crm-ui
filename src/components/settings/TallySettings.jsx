import React, { useEffect, useState } from 'react'
import tallyAPI from '../../api/tally'
import { validateTallyConfig } from '../../utils/tallyGstUtils'
import { T } from '../../constants/theme'
import TallyConnectionBadge from '../deals/TallyConnectionBadge'
import AppIcon from '../ui/AppIcon'

/**
 * TallySettings
 * Admin configuration panel for TallyPrime accounting & inventory bridge:
 * - Connection mode: LOCAL_AGENT (desktop agent) vs CLOUD_SERVER (remote Tally)
 * - Company profile & GSTIN mapping
 * - Accounting ledger mappings (Sales, CGST, SGST, IGST, Round Off)
 * - Order-to-Cash automation toggles
 * - AWS SQS FIFO queue health monitor & Dead-Letter Queue (DLQ) retry table
 * 
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function TallySettings() {
    const [config, setConfig] = useState({
        tallyCompanyName: '',
        syncMode: 'LOCAL_AGENT',
        serverUrl: 'http://localhost:9000',
        companyGstin: '',
        salesLedgerName: 'Sales Accounts',
        cgstLedgerName: 'Output CGST',
        sgstLedgerName: 'Output SGST',
        igstLedgerName: 'Output IGST',
        roundOffLedgerName: 'Round Off',
        defaultGodown: 'Main Location',
        agentApiKey: '',
        syncEnabled: true,
        autoCreateSalesOrder: true,
        autoCreateDeliveryNote: false,
        autoCreateSalesInvoice: false,
        sqsQueueUrl: '',
        requireQuoteApproval: false,
        defaultMaxDiscountPercent: '',
    })

    const [godowns, setGodowns] = useState([])
    const [dlqMessages, setDlqMessages] = useState([])
    const [queueData, setQueueData] = useState({ jobs: [], counts: { queued: 0, synced: 0, failed: 0 }, queueMode: 'FIFO_GROUP_ISOLATED', messageGroupId: '' })
    const [queueFilter, setQueueFilter] = useState('ALL')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [retryingId, setRetryingId] = useState(null)
    const [cancellingId, setCancellingId] = useState(null)
    const [retryingAll, setRetryingAll] = useState(false)
    const [errors, setErrors] = useState([])
    const [feedback, setFeedback] = useState(null)
    const [showApiKey, setShowApiKey] = useState(false)
    const [copiedKey, setCopiedKey] = useState(false)
    const [discoveredLedgers, setDiscoveredLedgers] = useState(null)
    const [refreshingLedgers, setRefreshingLedgers] = useState(false)
    const [customInputs, setCustomInputs] = useState({})

    const toggleCustomInput = (field) => {
        setCustomInputs(prev => ({ ...prev, [field]: !prev[field] }))
    }

    const handleRefreshLedgers = async () => {
        setRefreshingLedgers(true)
        try {
            const res = await tallyAPI.getLedgers()
            if (res?.data) {
                setDiscoveredLedgers(res.data)
                setFeedback({ type: 'success', message: `Discovered ${res.data.totalCount || 0} ledgers from Tally!` })
            }
        } catch (e) {
            setFeedback({ type: 'error', message: 'Failed to fetch ledgers from Tally. Ensure Tally Bridge is online.' })
        } finally {
            setRefreshingLedgers(false)
        }
    }

    useEffect(() => {
        let isMounted = true

        const fetchConfigAndDlq = async () => {
            setLoading(true)
            setErrors([])
            try {
                const [cfgRes, gdRes, dlqRes, ledgersRes, qRes] = await Promise.allSettled([
                    tallyAPI.getConfig(),
                    tallyAPI.getGodowns(),
                    tallyAPI.getDlqMessages(),
                    tallyAPI.getLedgers(),
                    tallyAPI.getCompanyQueue({ size: 25 }),
                ])

                if (!isMounted) return

                if (cfgRes.status === 'fulfilled') {
                    const data = cfgRes.value?.data || cfgRes.value || {}
                    setConfig(prev => ({
                        ...prev,
                        ...data,
                        syncEnabled: data.syncEnabled ?? true,
                        autoCreateSalesOrder: data.autoCreateSalesOrder ?? true,
                        requireQuoteApproval: Boolean(data.requireQuoteApproval),
                        defaultMaxDiscountPercent: data.defaultMaxDiscountPercent ?? '',
                        sqsQueueUrl: data.sqsQueueUrl ?? '',
                        syncMode: data.syncMode || 'LOCAL_AGENT',
                        serverUrl: data.serverUrl || 'http://localhost:9000',
                        salesLedgerName: data.salesLedgerName || 'Sales Accounts',
                        cgstLedgerName: data.cgstLedgerName || 'Output CGST',
                        sgstLedgerName: data.sgstLedgerName || 'Output SGST',
                        igstLedgerName: data.igstLedgerName || 'Output IGST',
                        roundOffLedgerName: data.roundOffLedgerName || 'Round Off',
                        defaultGodown: data.defaultGodown || 'Main Location',
                    }))
                }

                if (gdRes.status === 'fulfilled') {
                    const list = gdRes.value?.data || gdRes.value || []
                    setGodowns(Array.isArray(list) ? list : [])
                }

                if (dlqRes.status === 'fulfilled') {
                    const dlqList = dlqRes.value?.data || dlqRes.value || []
                    setDlqMessages(Array.isArray(dlqList) ? dlqList : [])
                }

                if (qRes.status === 'fulfilled') {
                    const qd = qRes.value?.data || qRes.value || {}
                    setQueueData({
                        jobs: Array.isArray(qd.jobs) ? qd.jobs : [],
                        counts: qd.counts || { queued: 0, synced: 0, failed: 0 },
                        queueMode: qd.queueMode || 'FIFO_GROUP_ISOLATED',
                        messageGroupId: qd.messageGroupId || '',
                    })
                }

                if (ledgersRes.status === 'fulfilled' && ledgersRes.value?.data) {
                    setDiscoveredLedgers(ledgersRes.value.data)
                }
            } catch (err) {
                console.error('Failed to load Tally config:', err)
            } finally {
                if (isMounted) setLoading(false)
            }
        }

        fetchConfigAndDlq()

        return () => {
            isMounted = false
        }
    }, [])

    const handleInputChange = (field, value) => {
        setConfig(prev => ({ ...prev, [field]: value }))
        if (errors.length > 0) setErrors([])
    }

    const handleSaveConfig = async () => {
        setFeedback(null)
        const validationErrors = validateTallyConfig(config)
        if (validationErrors.length > 0) {
            setErrors(validationErrors)
            return
        }

        setSaving(true)
        setErrors([])

        try {
            const payload = {
                tallyCompanyName: config.tallyCompanyName.trim(),
                syncMode: config.syncMode,
                serverUrl: config.serverUrl ? config.serverUrl.trim() : 'http://localhost:9000',
                companyGstin: config.companyGstin.trim().toUpperCase(),
                salesLedgerName: config.salesLedgerName.trim(),
                cgstLedgerName: config.cgstLedgerName.trim(),
                sgstLedgerName: config.sgstLedgerName.trim(),
                igstLedgerName: config.igstLedgerName.trim(),
                roundOffLedgerName: config.roundOffLedgerName ? config.roundOffLedgerName.trim() : 'Round Off',
                defaultGodown: config.defaultGodown || 'Main Location',
                syncEnabled: Boolean(config.syncEnabled),
                autoCreateSalesOrder: Boolean(config.autoCreateSalesOrder),
                autoCreateDeliveryNote: Boolean(config.autoCreateDeliveryNote),
                autoCreateSalesInvoice: Boolean(config.autoCreateSalesInvoice),
                sqsQueueUrl: config.sqsQueueUrl ? config.sqsQueueUrl.trim() : '',
                requireQuoteApproval: Boolean(config.requireQuoteApproval),
                defaultMaxDiscountPercent: config.defaultMaxDiscountPercent !== '' && config.defaultMaxDiscountPercent != null
                    ? Number(config.defaultMaxDiscountPercent)
                    : null,
            }

            const res = await tallyAPI.updateConfig(payload)
            const updated = res?.data || res || {}

            setConfig(prev => ({
                ...prev,
                ...updated,
                agentApiKey: updated.agentApiKey || prev.agentApiKey,
            }))

            setFeedback({
                type: 'success',
                message: 'TallyPrime configuration successfully saved!',
            })
        } catch (err) {
            console.error('Save configuration failed:', err)
            setFeedback({
                type: 'error',
                message: err?.response?.data?.message || err?.message || 'Failed to save configuration.',
            })
        } finally {
            setSaving(false)
        }
    }

    const handleCopyApiKey = () => {
        if (!config.agentApiKey) return
        navigator.clipboard?.writeText(config.agentApiKey)
        setCopiedKey(true)
        setTimeout(() => setCopiedKey(false), 2000)
    }

    const refreshCompanyQueue = async (filter = queueFilter) => {
        try {
            const qRes = await tallyAPI.getCompanyQueue({ status: filter === 'ALL' ? undefined : filter, size: 25 })
            const qd = qRes?.data || qRes || {}
            setQueueData({
                jobs: Array.isArray(qd.jobs) ? qd.jobs : [],
                counts: qd.counts || { queued: 0, synced: 0, failed: 0 },
                queueMode: qd.queueMode || 'FIFO_GROUP_ISOLATED',
                messageGroupId: qd.messageGroupId || '',
            })
        } catch (_) {}
    }

    const handleRetryDlq = async (dlqId) => {
        setRetryingId(dlqId)
        try {
            await tallyAPI.retryDlqMessage(dlqId)
            setDlqMessages(prev => prev.filter(m => m.id !== dlqId))
            await refreshCompanyQueue()
            setFeedback({
                type: 'success',
                message: `Message #${dlqId} successfully re-enqueued to Company Sync Queue!`,
            })
        } catch (err) {
            console.error('Failed to retry DLQ message:', err)
            setFeedback({
                type: 'error',
                message: err?.response?.data?.message || err?.message || `Failed to retry message #${dlqId}`,
            })
        } finally {
            setRetryingId(null)
        }
    }

    const handleCancelQueueJob = async (jobId) => {
        setCancellingId(jobId)
        try {
            await tallyAPI.cancelQueueJob(jobId, 'Cancelled by admin in Company Queue Monitor')
            await refreshCompanyQueue()
            setFeedback({ type: 'success', message: `Queued job #${jobId} cancelled.` })
        } catch (err) {
            setFeedback({ type: 'error', message: err?.response?.data?.message || `Failed to cancel job #${jobId}` })
        } finally {
            setCancellingId(null)
        }
    }

    const handleRetryAllFailed = async () => {
        setRetryingAll(true)
        try {
            const res = await tallyAPI.retryAllFailedJobs()
            const cnt = res?.data?.retriedCount ?? 0
            setDlqMessages([])
            await refreshCompanyQueue()
            setFeedback({ type: 'success', message: `Re-enqueued ${cnt} failed company job(s).` })
        } catch (err) {
            setFeedback({ type: 'error', message: err?.response?.data?.message || 'Failed to retry failed queue jobs' })
        } finally {
            setRetryingAll(false)
        }
    }

    if (loading) {
        return (
            <div className="p-12 text-center text-sm" style={{ color: T.textMuted }}>
                <AppIcon name="sync" className="text-[28px] animate-spin block mb-2" style={{ color: T.primary }} />
                Loading TallyPrime configuration and sync queue health...
            </div>
        )
    }

    return (
        <div className="flex flex-col gap-6 w-full">
            {/* Header banner */}
            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 sm:p-7 rounded-3xl border relative overflow-hidden transition-all duration-300"
                style={{
                    background: T.surface,
                    borderColor: T.border,
                    boxShadow: '0 8px 24px -6px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
                }}
            >
                <div
                    className="absolute inset-x-0 top-0 h-[2px]"
                    style={{ background: `linear-gradient(90deg, transparent 0%, ${T.primary}50 50%, transparent 100%)` }}
                />
                <div className="flex items-center gap-4">
                    <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                        style={{
                            background: T.primaryDim,
                            border: `1px solid ${T.primary}35`,
                            boxShadow: `0 4px 14px ${T.primary}20`,
                        }}
                    >
                        <AppIcon name="receipt_long" className="filled text-[24px]" style={{ color: T.primary }} />
                    </div>
                    <div>
                        <div className="flex items-center gap-3 flex-wrap">
                            <h3 className="text-base sm:text-lg font-black tracking-tight" style={{ color: T.textPrimary }}>
                                TallyPrime Accounting &amp; Factory Inventory Bridge
                            </h3>
                            <TallyConnectionBadge />
                        </div>
                        <p className="text-xs sm:text-sm mt-0.5 leading-relaxed" style={{ color: T.textMuted }}>
                            Connect your Tally company, configure Indian GST tax ledgers, and monitor your Cloud Sync Queue.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    data-testid="tally-save-config-btn"
                    onClick={handleSaveConfig}
                    disabled={saving}
                    className="crm-btn-primary shrink-0"
                >
                    <AppIcon name={saving ? 'sync' : 'save'} className="text-[16px]" />
                    <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
                </button>
            </div>

            {/* Validation Errors banner */}
            {errors.length > 0 && (
                <div className="p-4 rounded-xl border text-xs flex flex-col gap-1" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                    <div className="font-bold flex items-center gap-1.5">
                        <AppIcon name="error" className="text-[16px]" />
                        Please correct the following errors before saving:
                    </div>
                    <ul className="list-disc list-inside ml-5 mt-1 space-y-0.5">
                        {errors.map((err, i) => (
                            <li key={i}>{err}</li>
                        ))}
                    </ul>
                </div>
            )}

            {/* Feedback message */}
            {feedback && (
                <div
                    className="p-4 rounded-xl text-xs flex items-center gap-2 border"
                    style={{
                        background: feedback.type === 'success' ? T.successDim : T.errorDim,
                        borderColor: (feedback.type === 'success' ? T.success : T.error) + '40',
                        color: feedback.type === 'success' ? T.success : T.error,
                    }}
                >
                    <AppIcon name={feedback.type === 'success' ? 'check_circle' : 'error'} className="text-[16px]" />
                    <span>{feedback.message}</span>
                </div>
            )}

            {/* 1. Connection Mode & Company Profile */}
            <div className="p-6 rounded-2xl border shadow-sm flex flex-col gap-5" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex items-center gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                    <AppIcon name="hub" className="text-[20px]" style={{ color: T.primary }} />
                    <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>1. Connection Mode & Company Master</h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Tally Company Name */}
                    <div>
                        <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                            Tally Company Name <span style={{ color: T.error }}>*</span>
                        </label>
                        <input
                            type="text"
                            data-testid="tally-company-name-input"
                            name="tallyCompanyName"
                            value={config.tallyCompanyName || ''}
                            onChange={e => handleInputChange('tallyCompanyName', e.target.value)}
                            placeholder="e.g. Steel Dynamics Tally"
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                            Exact name of the company open in TallyPrime.
                        </p>
                    </div>

                    {/* Company GSTIN */}
                    <div>
                        <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                            Company GSTIN (15 Digits) <span style={{ color: T.error }}>*</span>
                        </label>
                        <input
                            type="text"
                            maxLength={15}
                            data-testid="tally-company-gstin-input"
                            name="companyGstin"
                            value={config.companyGstin || ''}
                            onChange={e => handleInputChange('companyGstin', e.target.value.toUpperCase())}
                            placeholder="e.g. 27AABCS1429B1Z1"
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono uppercase outline-none transition focus:ring-2"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                            First 2 digits represent your Indian state code for GST splitting.
                        </p>
                    </div>

                    {/* Sync Mode Toggle */}
                    <div>
                        <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                            Operational Sync Mode <span style={{ color: T.error }}>*</span>
                        </label>
                        <select
                            data-testid="tally-sync-mode-select"
                            name="syncMode"
                            value={config.syncMode || 'LOCAL_AGENT'}
                            onChange={e => handleInputChange('syncMode', e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        >
                            <option value="LOCAL_AGENT" style={{ background: T.surface, color: T.textPrimary }}>Local Desktop Agent (Background Poller on Port 9000)</option>
                            <option value="CLOUD_SERVER" style={{ background: T.surface, color: T.textPrimary }}>Cloud Server Tally (Direct HTTP/HTTPS)</option>
                        </select>
                        <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                            Local Desktop Mode communicates with Tally running on your local machine.
                        </p>
                    </div>

                    {/* Server URL (when in CLOUD_SERVER mode) */}
                    <div>
                        <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                            Tally Server URL {config.syncMode === 'CLOUD_SERVER' && <span style={{ color: T.error }}>*</span>}
                        </label>
                        <input
                            type="text"
                            data-testid="tally-server-url-input"
                            name="serverUrl"
                            value={config.serverUrl || ''}
                            onChange={e => handleInputChange('serverUrl', e.target.value)}
                            placeholder="http://localhost:9000"
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                            Default local port is 9000. Required for cloud server mode.
                        </p>
                    </div>
                </div>

                {/* Local Desktop Agent Key Info Card */}
                {config.syncMode === 'LOCAL_AGENT' && config.agentApiKey && (
                    <div className="p-4 rounded-xl border flex flex-col gap-2.5" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                            <div>
                                <p className="text-xs font-bold" style={{ color: T.textPrimary }}>Local Bridge Agent API Key</p>
                                <p className="text-[11px] font-mono mt-0.5" style={{ color: T.textMuted }}>
                                    {showApiKey ? config.agentApiKey : '••••••••••••••••••••••••••••••••'}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <a
                                    href="/TallyBridge.zip"
                                    download="TallyBridge.zip"
                                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                    title="Download Windows Desktop Bridge"
                                >
                                    <AppIcon name="download" className="text-[14px]" />
                                    Download Bridge (.zip)
                                </a>
                                <button
                                    type="button"
                                    onClick={() => setShowApiKey(!showApiKey)}
                                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                                >
                                    {showApiKey ? 'Hide' : 'Reveal'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyApiKey}
                                    className="px-3 py-1.5 rounded-lg text-white text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                                    style={{ background: T.primary }}
                                    onMouseEnter={e => e.currentTarget.style.background = T.primaryHover}
                                    onMouseLeave={e => e.currentTarget.style.background = T.primary}
                                >
                                    <AppIcon name={copiedKey ? 'check' : 'content_copy'} className="text-[14px]" />
                                    {copiedKey ? 'Copied!' : 'Copy Key'}
                                </button>
                            </div>
                        </div>
                        <p className="text-[11px] pt-2 border-t leading-relaxed" style={{ borderColor: T.borderSubtle, color: T.textMuted }}>
                            <strong style={{ color: T.textPrimary }}>Windows Setup:</strong> Before extracting, right-click <code className="font-mono">TallyBridge.zip</code> → <strong>Properties</strong> → tick <strong>Unblock</strong> → <strong>OK</strong>. Then extract the folder and open <code className="font-mono">Launch-Tally-Bridge.bat</code> (Java included, no Admin needed).
                        </p>
                    </div>
                )}
            </div>

            {/* 2. Ledger Mappings & Default Godown */}
            <div className="p-6 rounded-2xl border shadow-sm flex flex-col gap-5" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex flex-wrap items-center justify-between pb-3 border-b gap-2" style={{ borderColor: T.borderSubtle }}>
                    <div className="flex items-center gap-2">
                        <AppIcon name="account_balance" className="text-[20px]" style={{ color: T.primary }} />
                        <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>2. Accounting Ledgers Mapping</h4>
                    </div>
                    <div className="flex items-center gap-2">
                        {discoveredLedgers?.totalCount > 0 ? (
                            <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-full flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                {discoveredLedgers.totalCount} Ledgers Discovered from Tally
                            </span>
                        ) : (
                            <span className="text-[11px] text-gray-400">
                                Discovered automatically when Bridge connects
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={handleRefreshLedgers}
                            disabled={refreshingLedgers}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer disabled:opacity-50"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                            title="Refresh Chart of Accounts live from Tally"
                        >
                            <AppIcon name="sync" className={`text-[14px] ${refreshingLedgers ? 'animate-spin' : ''}`} />
                            <span>{refreshingLedgers ? 'Syncing...' : 'Sync from Tally'}</span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {/* Sales Ledger */}
                    {(() => {
                        const hasOptions = discoveredLedgers?.salesLedgers && discoveredLedgers.salesLedgers.length > 0
                        const isCustom = customInputs['salesLedgerName']
                        const val = config.salesLedgerName || ''
                        return (
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold" style={{ color: T.textSecondary }}>
                                        Sales Ledger Name <span style={{ color: T.error }}>*</span>
                                    </label>
                                    {hasOptions && (
                                        <button
                                            type="button"
                                            onClick={() => toggleCustomInput('salesLedgerName')}
                                            className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer flex items-center gap-0.5"
                                        >
                                            <AppIcon name={isCustom ? "list" : "edit"} className="text-[12px]" />
                                            <span>{isCustom ? "Select from Tally" : "Custom"}</span>
                                        </button>
                                    )}
                                </div>
                                {!isCustom && hasOptions ? (
                                    <select
                                        data-testid="tally-sales-ledger-input"
                                        name="salesLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('salesLedgerName', e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2 font-medium cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Select Sales Ledger --</option>
                                        {discoveredLedgers.salesLedgers.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        {val && !discoveredLedgers.salesLedgers.includes(val) && (
                                            <option value={val}>{val} (Current)</option>
                                        )}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        data-testid="tally-sales-ledger-input"
                                        name="salesLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('salesLedgerName', e.target.value)}
                                        placeholder="Sales Accounts"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                )}
                            </div>
                        )
                    })()}

                    {/* CGST Ledger */}
                    {(() => {
                        const hasOptions = discoveredLedgers?.taxLedgers && discoveredLedgers.taxLedgers.length > 0
                        const isCustom = customInputs['cgstLedgerName']
                        const val = config.cgstLedgerName || ''
                        return (
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold" style={{ color: T.textSecondary }}>
                                        CGST Ledger Name <span style={{ color: T.error }}>*</span>
                                    </label>
                                    {hasOptions && (
                                        <button
                                            type="button"
                                            onClick={() => toggleCustomInput('cgstLedgerName')}
                                            className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer flex items-center gap-0.5"
                                        >
                                            <AppIcon name={isCustom ? "list" : "edit"} className="text-[12px]" />
                                            <span>{isCustom ? "Select from Tally" : "Custom"}</span>
                                        </button>
                                    )}
                                </div>
                                {!isCustom && hasOptions ? (
                                    <select
                                        data-testid="tally-cgst-ledger-input"
                                        name="cgstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('cgstLedgerName', e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2 font-medium cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Select CGST Ledger --</option>
                                        {discoveredLedgers.taxLedgers.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        {val && !discoveredLedgers.taxLedgers.includes(val) && (
                                            <option value={val}>{val} (Current)</option>
                                        )}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        data-testid="tally-cgst-ledger-input"
                                        name="cgstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('cgstLedgerName', e.target.value)}
                                        placeholder="Output CGST"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                )}
                            </div>
                        )
                    })()}

                    {/* SGST Ledger */}
                    {(() => {
                        const hasOptions = discoveredLedgers?.taxLedgers && discoveredLedgers.taxLedgers.length > 0
                        const isCustom = customInputs['sgstLedgerName']
                        const val = config.sgstLedgerName || ''
                        return (
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold" style={{ color: T.textSecondary }}>
                                        SGST Ledger Name <span style={{ color: T.error }}>*</span>
                                    </label>
                                    {hasOptions && (
                                        <button
                                            type="button"
                                            onClick={() => toggleCustomInput('sgstLedgerName')}
                                            className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer flex items-center gap-0.5"
                                        >
                                            <AppIcon name={isCustom ? "list" : "edit"} className="text-[12px]" />
                                            <span>{isCustom ? "Select from Tally" : "Custom"}</span>
                                        </button>
                                    )}
                                </div>
                                {!isCustom && hasOptions ? (
                                    <select
                                        data-testid="tally-sgst-ledger-input"
                                        name="sgstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('sgstLedgerName', e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2 font-medium cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Select SGST Ledger --</option>
                                        {discoveredLedgers.taxLedgers.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        {val && !discoveredLedgers.taxLedgers.includes(val) && (
                                            <option value={val}>{val} (Current)</option>
                                        )}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        data-testid="tally-sgst-ledger-input"
                                        name="sgstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('sgstLedgerName', e.target.value)}
                                        placeholder="Output SGST"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                )}
                            </div>
                        )
                    })()}

                    {/* IGST Ledger */}
                    {(() => {
                        const hasOptions = discoveredLedgers?.taxLedgers && discoveredLedgers.taxLedgers.length > 0
                        const isCustom = customInputs['igstLedgerName']
                        const val = config.igstLedgerName || ''
                        return (
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold" style={{ color: T.textSecondary }}>
                                        IGST Ledger Name <span style={{ color: T.error }}>*</span>
                                    </label>
                                    {hasOptions && (
                                        <button
                                            type="button"
                                            onClick={() => toggleCustomInput('igstLedgerName')}
                                            className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer flex items-center gap-0.5"
                                        >
                                            <AppIcon name={isCustom ? "list" : "edit"} className="text-[12px]" />
                                            <span>{isCustom ? "Select from Tally" : "Custom"}</span>
                                        </button>
                                    )}
                                </div>
                                {!isCustom && hasOptions ? (
                                    <select
                                        data-testid="tally-igst-ledger-input"
                                        name="igstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('igstLedgerName', e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2 font-medium cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Select IGST Ledger --</option>
                                        {discoveredLedgers.taxLedgers.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        {val && !discoveredLedgers.taxLedgers.includes(val) && (
                                            <option value={val}>{val} (Current)</option>
                                        )}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        data-testid="tally-igst-ledger-input"
                                        name="igstLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('igstLedgerName', e.target.value)}
                                        placeholder="Output IGST"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                )}
                            </div>
                        )
                    })()}

                    {/* Round-off Ledger */}
                    {(() => {
                        const hasOptions = discoveredLedgers?.roundOffLedgers && discoveredLedgers.roundOffLedgers.length > 0
                        const isCustom = customInputs['roundOffLedgerName']
                        const val = config.roundOffLedgerName || ''
                        return (
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold" style={{ color: T.textSecondary }}>
                                        Round-off Ledger Name
                                    </label>
                                    {hasOptions && (
                                        <button
                                            type="button"
                                            onClick={() => toggleCustomInput('roundOffLedgerName')}
                                            className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer flex items-center gap-0.5"
                                        >
                                            <AppIcon name={isCustom ? "list" : "edit"} className="text-[12px]" />
                                            <span>{isCustom ? "Select from Tally" : "Custom"}</span>
                                        </button>
                                    )}
                                </div>
                                {!isCustom && hasOptions ? (
                                    <select
                                        data-testid="tally-roundoff-ledger-input"
                                        name="roundOffLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('roundOffLedgerName', e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2 font-medium cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Select Round-Off Ledger --</option>
                                        {discoveredLedgers.roundOffLedgers.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        {val && !discoveredLedgers.roundOffLedgers.includes(val) && (
                                            <option value={val}>{val} (Current)</option>
                                        )}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        data-testid="tally-roundoff-ledger-input"
                                        name="roundOffLedgerName"
                                        value={val}
                                        onChange={e => handleInputChange('roundOffLedgerName', e.target.value)}
                                        placeholder="Round Off"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none transition focus:ring-2"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                )}
                            </div>
                        )
                    })()}
                </div>
            </div>

            {/* 3. Automation Toggles */}
            <div className="p-6 rounded-2xl border shadow-sm flex flex-col gap-4" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex items-center gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                    <AppIcon name="bolt" className="text-[20px]" style={{ color: T.primary }} />
                    <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>3. Factory Order-to-Cash Automation</h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <input
                            type="checkbox"
                            checked={config.syncEnabled ?? true}
                            onChange={e => handleInputChange('syncEnabled', e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded"
                            style={{ accentColor: T.primary }}
                        />
                        <div>
                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>Master Synchronization Active</span>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                Enable outbound voucher publishing to the Cloud Sync Queue.
                            </span>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <input
                            type="checkbox"
                            checked={config.autoCreateSalesOrder ?? true}
                            onChange={e => handleInputChange('autoCreateSalesOrder', e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded"
                            style={{ accentColor: T.primary }}
                        />
                        <div>
                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>Auto-Create Sales Order on Won Deals</span>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                Automatically reserves inventory in Tally upon marking deal WON.
                            </span>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <input
                            type="checkbox"
                            checked={config.autoCreateDeliveryNote ?? false}
                            onChange={e => handleInputChange('autoCreateDeliveryNote', e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded"
                            style={{ accentColor: T.primary }}
                        />
                        <div>
                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>Auto-Create Delivery Note on Dispatch</span>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                Deducts physical godown stock when goods are packed.
                            </span>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <input
                            type="checkbox"
                            checked={config.autoCreateSalesInvoice ?? false}
                            onChange={e => handleInputChange('autoCreateSalesInvoice', e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded"
                            style={{ accentColor: T.primary }}
                        />
                        <div>
                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>Auto-Create Sales Tax Invoice</span>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                Finalizes billing and posts customer ledger debits in Tally.
                            </span>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <input
                            type="checkbox"
                            checked={config.requireQuoteApproval ?? false}
                            onChange={e => handleInputChange('requireQuoteApproval', e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded"
                            style={{ accentColor: T.primary }}
                        />
                        <div>
                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>Require Customer Quote Approval Before SO</span>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                Holds Sales Order creation until Quote is manually approved (call/email/WhatsApp).
                            </span>
                        </div>
                    </label>

                    <div className="p-3.5 rounded-xl border flex flex-col gap-2" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold" style={{ color: T.textPrimary }}>Max Item Discount Cap (%)</span>
                            <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.5"
                                placeholder="100 (No Cap)"
                                value={config.defaultMaxDiscountPercent ?? ''}
                                onChange={e => handleInputChange('defaultMaxDiscountPercent', e.target.value)}
                                className="w-28 px-2.5 py-1 rounded-lg border text-xs font-semibold text-right outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                        <span className="text-[11px]" style={{ color: T.textMuted }}>
                            Company/industry ceiling combining Tally item trade discount + extra CRM discount.
                        </span>
                    </div>
                </div>

                <div className="pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                    <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                        Dedicated AWS SQS FIFO Queue URL (Optional Enterprise Tenant Isolation)
                    </label>
                    <input
                        type="text"
                        placeholder="Leave blank to use default isolated MessageGroupId FIFO queue"
                        value={config.sqsQueueUrl || ''}
                        onChange={e => handleInputChange('sqsQueueUrl', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                    />
                </div>
            </div>

            {/* 4. Per-Company SQS Queue & Failed Jobs Monitor */}
            <div
                data-testid="tally-queue-health-card"
                className="p-6 rounded-2xl border shadow-sm flex flex-col gap-4"
                style={{ background: T.surface, borderColor: T.border }}
            >
                <div className="flex flex-wrap items-center justify-between pb-3 border-b gap-2" style={{ borderColor: T.borderSubtle }}>
                    <div className="flex items-center gap-2">
                        <AppIcon name="dns" className="text-[20px]" style={{ color: T.primary }} />
                        <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>4. Per-Company SQS Queue &amp; Jobs Monitor</h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold" style={{ background: T.successDim, color: T.success }}>
                            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: T.success }}></span>
                            {queueData.queueMode === 'DEDICATED_SQS' ? 'Dedicated Tenant Queue' : `Group #${queueData.messageGroupId || config.companyId || '-'} Isolated`}
                        </span>
                        <button
                            type="button"
                            onClick={() => refreshCompanyQueue(queueFilter)}
                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        >
                            Refresh
                        </button>
                        {(queueData.counts?.failed > 0 || dlqMessages.length > 0) && (
                            <button
                                type="button"
                                onClick={handleRetryAllFailed}
                                disabled={retryingAll}
                                className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: T.primary }}
                            >
                                {retryingAll ? 'Retrying...' : 'Retry All Failed'}
                            </button>
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Queued / Uploading</p>
                        <p className="text-base font-black mt-1" style={{ color: '#f59e0b' }}>{queueData.counts?.queued ?? 0}</p>
                    </div>
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Synced Vouchers</p>
                        <p className="text-base font-black mt-1" style={{ color: '#10b981' }}>{queueData.counts?.synced ?? 0}</p>
                    </div>
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Failed / DLQ</p>
                        <p className="text-base font-black mt-1" style={{ color: (queueData.counts?.failed ?? dlqMessages.length) > 0 ? T.error : T.success }}>
                            {queueData.counts?.failed ?? dlqMessages.length}
                        </p>
                    </div>
                </div>

                {/* Company Queue Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {['ALL', 'QUEUED', 'FAILED', 'SYNCED'].map(tab => (
                        <button
                            key={tab}
                            type="button"
                            onClick={() => { setQueueFilter(tab); refreshCompanyQueue(tab) }}
                            className="px-3 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer"
                            style={queueFilter === tab
                                ? { background: T.primary, borderColor: T.primary, color: '#fff' }
                                : { background: T.surfaceRaised, borderColor: T.borderSubtle, color: T.textSecondary }}
                        >
                            {tab}
                        </button>
                    ))}
                </div>

                {/* Company Queue Jobs Table */}
                <div className="mt-1">
                    {queueData.jobs.length === 0 ? (
                        <div className="p-6 text-center rounded-xl border text-xs" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle, color: T.textMuted }}>
                            No queue jobs matching filter "{queueFilter}" for your company.
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: T.border }}>
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                        <th className="p-2.5">Job ID</th>
                                        <th className="p-2.5">Deal / Stage</th>
                                        <th className="p-2.5">Status</th>
                                        <th className="p-2.5">Group / Voucher</th>
                                        <th className="p-2.5 text-center">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {queueData.jobs.map(job => (
                                        <tr key={job.id} style={{ borderTop: '1px solid ' + T.borderSubtle, color: T.textPrimary }}>
                                            <td className="p-2.5 font-mono" style={{ color: T.textMuted }}>#{job.id}</td>
                                            <td className="p-2.5">
                                                <span className="font-semibold block truncate max-w-[180px]">{job.dealTitle || `Deal #${job.dealId || '-'}`}</span>
                                                <span className="text-[10px]" style={{ color: T.textMuted }}>{job.voucherType || job.stage}</span>
                                            </td>
                                            <td className="p-2.5">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    job.status === 'SYNCED' ? 'bg-emerald-500/10 text-emerald-500'
                                                    : (job.status === 'QUEUED' || job.status === 'PENDING') ? 'bg-amber-500/10 text-amber-500'
                                                    : 'bg-rose-500/10 text-rose-500'
                                                }`}>{job.status}</span>
                                                {job.errorMessage && (
                                                    <span className="block text-[10px] truncate max-w-[200px] mt-0.5" style={{ color: T.error }} title={job.errorMessage}>{job.errorMessage}</span>
                                                )}
                                            </td>
                                            <td className="p-2.5 font-mono text-[10px]" style={{ color: T.textMuted }}>
                                                {job.voucherNumber || `grp-${job.messageGroupId}`}
                                            </td>
                                            <td className="p-2.5 text-center">
                                                {(job.status === 'QUEUED' || job.status === 'PENDING') && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCancelQueueJob(job.id)}
                                                        disabled={cancellingId === job.id}
                                                        className="px-2.5 py-1 rounded border text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                                        style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}
                                                    >
                                                        {cancellingId === job.id ? 'Cancelling...' : 'Cancel'}
                                                    </button>
                                                )}
                                                {(job.status === 'FAILED' || job.isDlq) && (
                                                    <button
                                                        type="button"
                                                        data-testid="tally-dlq-retry-btn"
                                                        onClick={() => handleRetryDlq(job.id)}
                                                        disabled={retryingId === job.id}
                                                        className="px-2.5 py-1 rounded text-white font-bold text-[10px] transition cursor-pointer disabled:opacity-50"
                                                        style={{ background: T.primary }}
                                                    >
                                                        {retryingId === job.id ? 'Retrying...' : 'Retry'}
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
