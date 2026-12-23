import { useCallback, useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import manufacturingAPI from '../../api/manufacturing'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { T } from '../../constants/theme'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'
import CustomSelect from '../ui/CustomSelect'
import SearchableSelect from '../SearchableSelect'

const SAMPLE_STAGES = [
    { value: 'PROTO', label: 'R1 / Proto Sample' },
    { value: 'LAB_DIP', label: 'Lab Dip / Shade Match' },
    { value: 'FIT_SAMPLE', label: 'Fit / Tolerance Sample' },
    { value: 'REVISION', label: 'Revision Round' },
    { value: 'GOLDEN_SEALED', label: 'Golden Sealed Master' },
    { value: 'PPAP_TRIAL', label: 'PPAP / Batch Trial' },
]

const SAMPLE_STATUSES = [
    'REQUESTED',
    'IN_PRODUCTION',
    'DISPATCHED',
    'UNDER_REVIEW',
    'CHANGES_REQUESTED',
    'APPROVED',
    'REJECTED',
    'CONVERTED_TO_BULK',
]

const STATUS_BADGES = {
    REQUESTED: { bg: 'rgba(148,163,184,0.16)', color: '#64748B' },
    IN_PRODUCTION: { bg: 'rgba(14,165,233,0.14)', color: '#0284C7' },
    DISPATCHED: { bg: 'rgba(99,102,241,0.14)', color: '#6366F1' },
    UNDER_REVIEW: { bg: 'rgba(245,158,11,0.14)', color: '#D97706' },
    CHANGES_REQUESTED: { bg: 'rgba(249,115,22,0.14)', color: '#EA580C' },
    APPROVED: { bg: 'rgba(16,185,129,0.15)', color: '#059669' },
    REJECTED: { bg: 'rgba(244,63,94,0.14)', color: '#E11D48' },
    CONVERTED_TO_BULK: { bg: 'rgba(16,185,129,0.2)', color: '#047857' },
}

const PDI_BADGES = {
    NOT_REQUIRED: { label: 'PDI Optional', bg: 'rgba(148,163,184,0.14)', color: '#64748B' },
    PENDING: { label: 'PDI Pending (Blocks Dispatch)', bg: 'rgba(245,158,11,0.16)', color: '#D97706' },
    PASSED: { label: 'PDI Passed — Cleared', bg: 'rgba(16,185,129,0.15)', color: '#059669' },
    FAILED: { label: 'PDI Failed (Dispatch Blocked)', bg: 'rgba(244,63,94,0.15)', color: '#E11D48' },
}

const fmtInr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/**
 * Reusable Multi-Sampling, Sample Cost P&L, Zero-Value Sample Delivery Challan
 * & Pre-Dispatch QC Gate component used inside DealPanel ("Samples & QC"),
 * LeadProfile, and the company-wide Manufacturing Hub.
 */
export default function SampleTrackerSection({
    dealId = null,
    leadId = null,
    accountId = null,
    deal = null,
    itemSuggestion = '',
    onDealUpdated = null,
    showAll = false,
}) {
    const navigate = useNavigate()
    const role = useSelector((s) => s.auth?.role)
    const entitlements = useSelector((s) => s.auth?.entitlements)
    const companyId = useSelector((s) => s.auth?.companyId || localStorage.getItem('companyId'))
    const isSuperAdmin = role === 'SUPER_ADMIN'
    const featureAllowed = isSuperAdmin || isFeatureEnabled(entitlements, 'manufacturingSampling')

    const [loading, setLoading] = useState(featureAllowed)
    const [data, setData] = useState({ summary: {}, samples: [] })
    const [itemOptions, setItemOptions] = useState([])
    const [showForm, setShowForm] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [editingId, setEditingId] = useState(null)
    const [editDraft, setEditDraft] = useState({})
    const [convertSample, setConvertSample] = useState(null)
    const [convertDraft, setConvertDraft] = useState({ quantity: '100', unitPrice: '' })
    const [qcBusy, setQcBusy] = useState(false)
    const [qcNotesOverride, setQcNotesOverride] = useState(null)
    const qcNotes = qcNotesOverride !== null ? qcNotesOverride : (deal?.pdiQcNotes || '')

    const [form, setForm] = useState({
        itemName: itemSuggestion || '',
        sampleStage: 'PROTO',
        quantity: '2',
        unit: 'Pcs',
        specifications: '',
        makingCost: '0',
        courierCost: '0',
        courierName: '',
        awbTrackingNo: '',
        isChargeable: false,
        sampleChargeAmount: '0',
        followUpDays: '7',
        status: 'REQUESTED',
    })

    const loadSamples = useCallback(async () => {
        if (!featureAllowed) {
            setLoading(false)
            return
        }
        try {
            const params = {}
            if (dealId) params.dealId = dealId
            else if (leadId) params.leadId = leadId
            const res = await manufacturingAPI.listSamples(params)
            setData({
                summary: res?.summary || {},
                samples: Array.isArray(res?.samples) ? res.samples : [],
            })
        } catch (err) {
            if (err?.response?.status !== 402) {
                toast.error(err?.userMessage || 'Failed to load sample rounds')
            }
        } finally {
            setLoading(false)
        }
    }, [featureAllowed, dealId, leadId])

    useEffect(() => {
        if (!featureAllowed) return
        const t = setTimeout(() => { loadSamples() }, 0)
        return () => clearTimeout(t)
    }, [featureAllowed, loadSamples])

    // Best-effort ERP stock item autocomplete for sample form
    useEffect(() => {
        if (!featureAllowed || !companyId) return
        let mounted = true
        busyAPI.getActiveErp(companyId)
            .then(r => {
                const active = String(r?.data?.activeErp || 'NONE').toUpperCase()
                if (active === 'BUSY_ERP') {
                    return busyAPI.getItems({ size: 80 }).then(res => (res?.data || []).map(i => ({
                        id: i.busyItemName || i.itemName,
                        label: i.busyItemName || i.itemName,
                        sublabel: i.busyItemCode ? `Code: ${i.busyItemCode}` : (i.mainUnit || ''),
                    })))
                }
                if (active === 'TALLY_PRIME') {
                    return tallyAPI.getInventory().then(res => (res?.data || []).map(i => ({
                        id: i.tallyItemName || i.itemName,
                        label: i.tallyItemName || i.itemName,
                        sublabel: i.baseUnit || '',
                    })))
                }
                return []
            })
            .then(opts => {
                if (mounted && Array.isArray(opts)) setItemOptions(opts.filter(o => o.id))
            })
            .catch(() => {})
        return () => { mounted = false }
    }, [featureAllowed, companyId])

    if (!featureAllowed) {
        const meta = resolveFeatureMeta(
            entitlements,
            'manufacturingSampling',
            'Multi-Sampling, Zero-Value Sample Challans & PDI QC Gate'
        )
        return (
            <div
                className="p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                style={{ background: T.surfaceHigh, borderColor: T.border }}
            >
                <div className="flex items-start gap-3">
                    <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: T.primaryDim, color: T.primary }}
                    >
                        <AppIcon name="lock" className="text-[20px]" />
                    </div>
                    <div>
                        <p className="text-sm font-black" style={{ color: T.textPrimary }}>
                            Multi-Round Sampling & Pre-Dispatch QC Gate
                        </p>
                        <p className="text-xs mt-1 leading-relaxed" style={{ color: T.textSecondary }}>
                            Track R1-R3 Proto, Lab Dip & Golden Sealed sample rounds, issue GST Rule 55 zero-value sample challans to Tally/BUSY, monitor Sample P&L, and enforce PDI pass gates before bulk dispatch.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => triggerUpgradePrompt(meta)}
                    className="px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                    style={{ background: T.primary }}
                >
                    <AppIcon name="workspace_premium" className="text-[16px]" />
                    Upgrade to Unlock
                </button>
            </div>
        )
    }

    const handleCreateSample = async (e) => {
        e.preventDefault()
        if (!form.itemName?.trim()) {
            toast.error('Please enter or select a sample item name')
            return
        }
        setSubmitting(true)
        try {
            await manufacturingAPI.createSample({
                ...(dealId ? { dealId } : {}),
                ...(leadId ? { leadId } : {}),
                ...(accountId ? { accountId } : {}),
                itemName: form.itemName.trim(),
                sampleStage: form.sampleStage,
                quantity: Number(form.quantity || 1),
                unit: form.unit || 'Pcs',
                specifications: form.specifications,
                makingCost: Number(form.makingCost || 0),
                courierCost: Number(form.courierCost || 0),
                courierName: form.courierName,
                awbTrackingNo: form.awbTrackingNo,
                isChargeable: Boolean(form.isChargeable),
                sampleChargeAmount: form.isChargeable ? Number(form.sampleChargeAmount || 0) : 0,
                followUpDays: Number(form.followUpDays || 7),
                status: form.status,
            })
            toast.success('Sample round logged')
            setShowForm(false)
            setForm(prev => ({
                ...prev,
                specifications: '',
                courierName: '',
                awbTrackingNo: '',
                makingCost: '0',
                courierCost: '0',
            }))
            loadSamples()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to log sample round')
        } finally {
            setSubmitting(false)
        }
    }

    const handleSaveEdit = async (sampleId) => {
        setSubmitting(true)
        try {
            await manufacturingAPI.updateSample(sampleId, {
                status: editDraft.status,
                buyerFeedback: editDraft.buyerFeedback,
                makingCost: Number(editDraft.makingCost || 0),
                courierCost: Number(editDraft.courierCost || 0),
                courierName: editDraft.courierName,
                awbTrackingNo: editDraft.awbTrackingNo,
            })
            toast.success('Sample round updated')
            setEditingId(null)
            loadSamples()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to update sample')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDispatchChallan = async (sampleId) => {
        setSubmitting(true)
        try {
            const res = await manufacturingAPI.dispatchSampleChallan(sampleId)
            toast.success(
                `Zero-value Sample Delivery Challan queued (${res?.erpProvider || res?.provider || 'ERP'} Job #${res?.syncId || ''})`
            )
            loadSamples()
        } catch (err) {
            toast.error(err?.userMessage || err?.response?.data?.message || 'Failed to dispatch sample challan')
        } finally {
            setSubmitting(false)
        }
    }

    const handleConvertToBulkDeal = async (e) => {
        e.preventDefault()
        if (!convertSample) return
        setSubmitting(true)
        try {
            const res = await manufacturingAPI.convertSampleToDeal(convertSample.id, {
                quantity: Number(convertDraft.quantity || 100),
                ...(convertDraft.unitPrice ? { unitPrice: Number(convertDraft.unitPrice) } : {}),
            })
            toast.success(`Bulk Production Deal created (#${res?.dealId}) with PDI QC Gate enabled`)
            setConvertSample(null)
            if (onDealUpdated) onDealUpdated()
            if (!dealId && res?.dealId) {
                navigate(`/deals?dealId=${res.dealId}&tab=quote`)
                return
            }
            loadSamples()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to convert sample to bulk deal')
        } finally {
            setSubmitting(false)
        }
    }

    const handleUpdateQc = async (nextStatus) => {
        if (!dealId) return
        setQcBusy(true)
        try {
            await manufacturingAPI.updateDealPdiQc(dealId, {
                pdiQcStatus: nextStatus,
                pdiQcNotes: qcNotes,
            })
            toast.success(`Pre-Dispatch QC updated to ${nextStatus}`)
            setQcNotesOverride(null)
            if (onDealUpdated) onDealUpdated()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to update PDI QC status')
        } finally {
            setQcBusy(false)
        }
    }

    const summary = data.summary || {}
    const samples = data.samples || []
    const pdiStatus = String(deal?.pdiQcStatus || 'NOT_REQUIRED').toUpperCase()
    const pdiBadge = PDI_BADGES[pdiStatus] || PDI_BADGES.NOT_REQUIRED

    return (
        <div className="flex flex-col gap-4" data-testid="sample-tracker-section">
            {/* Summary P&L Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Approved Rounds</p>
                    <p className="text-base font-black mt-0.5 text-emerald-500">
                        {summary.approvedCount ?? 0} <span className="text-xs font-semibold" style={{ color: T.textMuted }}>/ {summary.totalSamples ?? samples.length}</span>
                    </p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Awaiting Buyer</p>
                    <p className="text-base font-black mt-0.5" style={{ color: T.primary }}>
                        {summary.awaitingFeedbackCount ?? 0}
                    </p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Follow-up Overdue</p>
                    <p className="text-base font-black mt-0.5" style={{ color: (summary.followUpOverdueCount || 0) > 0 ? T.error : T.textPrimary }}>
                        {summary.followUpOverdueCount ?? 0}
                    </p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Net Sample Cost</p>
                    <p className="text-base font-black mt-0.5" style={{ color: T.textPrimary }}>
                        {fmtInr(summary.netSampleCost ?? 0)}
                    </p>
                </div>
            </div>

            {/* Pre-Dispatch QC Gate (Deal context only) */}
            {dealId && deal && (
                <div
                    className="p-4 rounded-xl border flex flex-col gap-3"
                    style={{ background: T.surfaceHigh, borderColor: T.border }}
                    data-testid="pdi-qc-gate-card"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <AppIcon name="verified_user" className="text-[18px]" style={{ color: pdiBadge.color }} />
                            <span className="text-xs font-black" style={{ color: T.textPrimary }}>
                                Pre-Dispatch Inspection (PDI) QC Gate
                            </span>
                        </div>
                        <span
                            className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                            style={{ background: pdiBadge.bg, color: pdiBadge.color }}
                        >
                            {pdiBadge.label}
                        </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            value={qcNotes}
                            onChange={e => setQcNotesOverride(e.target.value)}
                            placeholder="QC inspection remarks / batch test certificate ref..."
                            className="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                disabled={qcBusy}
                                onClick={() => handleUpdateQc('PASSED')}
                                className="px-2.5 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: '#059669' }}
                            >
                                Pass PDI
                            </button>
                            <button
                                type="button"
                                disabled={qcBusy}
                                onClick={() => handleUpdateQc('FAILED')}
                                className="px-2.5 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: '#e11d48' }}
                            >
                                Fail PDI
                            </button>
                            <button
                                type="button"
                                disabled={qcBusy}
                                onClick={() => handleUpdateQc('PENDING')}
                                className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: T.surface, borderColor: T.border, color: '#d97706' }}
                            >
                                Require PDI
                            </button>
                            <button
                                type="button"
                                disabled={qcBusy}
                                onClick={() => handleUpdateQc('NOT_REQUIRED')}
                                className="px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
                            >
                                Clear
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Header + Log New Sample Button */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <AppIcon name="science" className="text-[18px]" style={{ color: T.primary }} />
                    <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
                        {showAll ? 'All Sample & Prototype Rounds' : 'Sample & Golden Master Rounds'}
                    </h4>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={loadSamples}
                        className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                    >
                        <AppIcon name="refresh" className="text-[14px]" />
                        Refresh
                    </button>
                    {!showAll && (
                        <button
                            type="button"
                            data-testid="log-sample-round-btn"
                            onClick={() => {
                                if (!showForm && itemSuggestion && !form.itemName) {
                                    setForm(prev => ({ ...prev, itemName: itemSuggestion }))
                                }
                                setShowForm(!showForm)
                            }}
                            className="px-3 py-1.5 rounded-lg text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                            style={{ background: T.primary }}
                        >
                            <AppIcon name={showForm ? 'close' : 'add'} className="text-[15px]" />
                            {showForm ? 'Close Form' : 'Log Sample Round'}
                        </button>
                    )}
                </div>
            </div>

            {/* Log Sample Round Collapsible Form */}
            {showForm && (
                <form
                    onSubmit={handleCreateSample}
                    className="p-4 rounded-xl border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                    style={{ background: T.surfaceHigh, borderColor: T.border }}
                    data-testid="sample-create-form"
                >
                    <div className="sm:col-span-2 lg:col-span-1">
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>
                            Item / Prototype Name *
                        </label>
                        {itemOptions.length > 0 ? (
                            <SearchableSelect
                                value={form.itemName}
                                onChange={(val) => setForm(prev => ({ ...prev, itemName: val || '' }))}
                                options={itemOptions}
                                placeholder="Search or enter item..."
                                creatable
                                compact
                                fullWidth
                            />
                        ) : (
                            <input
                                type="text"
                                required
                                value={form.itemName}
                                onChange={e => setForm(prev => ({ ...prev, itemName: e.target.value }))}
                                placeholder="e.g. Cotton Twill 280 GSM / M12 Flange"
                                className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        )}
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Sample Stage</label>
                        <CustomSelect
                            value={form.sampleStage}
                            onChange={val => setForm(prev => ({ ...prev, sampleStage: val }))}
                        >
                            {SAMPLE_STAGES.map(st => (
                                <option key={st.value} value={st.value}>{st.label}</option>
                            ))}
                        </CustomSelect>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Qty</label>
                            <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={form.quantity}
                                onChange={e => setForm(prev => ({ ...prev, quantity: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Unit</label>
                            <input
                                type="text"
                                value={form.unit}
                                onChange={e => setForm(prev => ({ ...prev, unit: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Making Cost (₹)</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.makingCost}
                            onChange={e => setForm(prev => ({ ...prev, makingCost: e.target.value }))}
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Courier Cost (₹)</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.courierCost}
                            onChange={e => setForm(prev => ({ ...prev, courierCost: e.target.value }))}
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Follow-Up SLA (Days)</label>
                        <CustomSelect
                            value={String(form.followUpDays)}
                            onChange={val => setForm(prev => ({ ...prev, followUpDays: val }))}
                        >
                            <option value="7">7 Days</option>
                            <option value="14">14 Days</option>
                            <option value="21">21 Days</option>
                        </CustomSelect>
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Courier Name</label>
                        <input
                            type="text"
                            value={form.courierName}
                            onChange={e => setForm(prev => ({ ...prev, courierName: e.target.value }))}
                            placeholder="BlueDart / DHL / Delhivery"
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div>
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>AWB / Tracking No</label>
                        <input
                            type="text"
                            value={form.awbTrackingNo}
                            onChange={e => setForm(prev => ({ ...prev, awbTrackingNo: e.target.value }))}
                            placeholder="Tracking reference"
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div className="flex items-end gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer pb-1.5" style={{ color: T.textPrimary }}>
                            <input
                                type="checkbox"
                                checked={form.isChargeable}
                                onChange={e => setForm(prev => ({ ...prev, isChargeable: e.target.checked }))}
                            />
                            Chargeable?
                        </label>
                        {form.isChargeable && (
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={form.sampleChargeAmount}
                                onChange={e => setForm(prev => ({ ...prev, sampleChargeAmount: e.target.value }))}
                                placeholder="Fee ₹"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        )}
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>
                            Technical Specifications / GSM / Finish / Tolerance
                        </label>
                        <input
                            type="text"
                            value={form.specifications}
                            onChange={e => setForm(prev => ({ ...prev, specifications: e.target.value }))}
                            placeholder="Pantone shade, Alloy grade, CNC tolerance ±0.02mm..."
                            className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-1">
                        <button
                            type="button"
                            onClick={() => setShowForm(false)}
                            className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer"
                            style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-4 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            style={{ background: T.primary }}
                        >
                            {submitting ? 'Saving...' : 'Save Sample Round'}
                        </button>
                    </div>
                </form>
            )}

            {/* Convert Approved Sample Modal / Inline Drawer */}
            {convertSample && (
                <form
                    onSubmit={handleConvertToBulkDeal}
                    className="p-4 rounded-xl border flex flex-col gap-3"
                    style={{ background: T.primaryDim, borderColor: T.primary }}
                >
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-black" style={{ color: T.textPrimary }}>
                            Convert Approved Round R{convertSample.roundNumber} ({convertSample.itemName}) to Bulk Production Deal
                        </p>
                        <button type="button" onClick={() => setConvertSample(null)} className="text-xs cursor-pointer" style={{ color: T.textMuted }}>
                            <AppIcon name="close" className="text-[16px]" />
                        </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Bulk Order Qty *</label>
                            <input
                                type="number"
                                min="1"
                                required
                                value={convertDraft.quantity}
                                onChange={e => setConvertDraft(prev => ({ ...prev, quantity: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Unit Rate ₹ (Optional)</label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Auto from ERP Catalog"
                                value={convertDraft.unitPrice}
                                onChange={e => setConvertDraft(prev => ({ ...prev, unitPrice: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                        <div className="flex items-end">
                            <button
                                type="submit"
                                disabled={submitting}
                                className="w-full px-3 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                style={{ background: '#059669' }}
                            >
                                {submitting ? 'Creating Deal...' : 'Create Bulk Deal'}
                            </button>
                        </div>
                    </div>
                </form>
            )}

            {/* Samples List */}
            {loading ? (
                <div className="p-8 text-center text-xs" style={{ color: T.textMuted }}>
                    Loading sample history...
                </div>
            ) : samples.length === 0 ? (
                <div
                    className="p-8 rounded-xl border text-center flex flex-col items-center gap-2"
                    style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}
                >
                    <AppIcon name="science" className="text-[28px]" style={{ color: T.textMuted }} />
                    <p className="text-xs font-bold" style={{ color: T.textPrimary }}>No Sample Rounds Logged Yet</p>
                    <p className="text-[11px] max-w-md" style={{ color: T.textMuted }}>
                        Log Proto, Lab Dip, Fit, or Golden Master sample iterations, track sample costs & buyer sign-off, and dispatch GST Rule 55 zero-value sample challans to ERP.
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-2.5">
                    {samples.map(s => {
                        const badge = STATUS_BADGES[s.status] || STATUS_BADGES.REQUESTED
                        const isEditing = editingId === s.id
                        const challanDispatched = Boolean(s.erpChallanStatus && s.erpChallanStatus !== 'NONE' && s.erpChallanStatus !== 'FAILED')

                        return (
                            <div
                                key={s.id}
                                className="p-3.5 rounded-xl border flex flex-col gap-2.5"
                                style={{ background: T.surface, borderColor: T.border }}
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span
                                            className="px-2 py-0.5 rounded-md text-[11px] font-black font-mono"
                                            style={{ background: T.primaryDim, color: T.primary }}
                                        >
                                            R{s.roundNumber}
                                        </span>
                                        <span className="text-xs font-black" style={{ color: T.textPrimary }}>
                                            {s.itemName}
                                        </span>
                                        <span
                                            className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                                            style={{ background: T.surfaceHigh, color: T.textSecondary, border: `1px solid ${T.borderSubtle}` }}
                                        >
                                            {s.sampleStage} • {s.quantity} {s.unit}
                                        </span>
                                        {s.followUpOverdue && (
                                            <span
                                                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                                                style={{ background: T.errorDim, color: T.error }}
                                            >
                                                SLA Follow-Up Overdue
                                            </span>
                                        )}
                                    </div>

                                    <span
                                        className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase"
                                        style={{ background: badge.bg, color: badge.color }}
                                    >
                                        {s.status?.replace(/_/g, ' ')}
                                    </span>
                                </div>

                                {(s.accountName || s.dealTitle || s.leadTitle) && showAll && (
                                    <div className="text-[11px] flex flex-wrap gap-3" style={{ color: T.textSecondary }}>
                                        {s.accountName && <span>Account: <strong>{s.accountName}</strong></span>}
                                        {s.dealTitle && (
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/deals`)}
                                                className="underline cursor-pointer"
                                                style={{ color: T.primary }}
                                            >
                                                Deal: {s.dealTitle}
                                            </button>
                                        )}
                                        {s.leadTitle && <span>Lead: {s.leadTitle}</span>}
                                    </div>
                                )}

                                {s.specifications && (
                                    <p className="text-xs" style={{ color: T.textSecondary }}>
                                        Specs: {s.specifications}
                                    </p>
                                )}

                                {s.buyerFeedback && (
                                    <p
                                        className="text-xs px-2.5 py-1.5 rounded-lg"
                                        style={{ background: T.surfaceHigh, color: T.textPrimary }}
                                    >
                                        Buyer Feedback: {s.buyerFeedback}
                                    </p>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t text-[11px]" style={{ borderColor: T.borderSubtle }}>
                                    <div className="flex flex-wrap items-center gap-3" style={{ color: T.textMuted }}>
                                        <span>Making: <strong style={{ color: T.textPrimary }}>{fmtInr(s.makingCost)}</strong></span>
                                        <span>Courier: <strong style={{ color: T.textPrimary }}>{fmtInr(s.courierCost)}</strong></span>
                                        {s.isChargeable && (
                                            <span className="text-emerald-600 font-bold">Charged: {fmtInr(s.sampleChargeAmount)}</span>
                                        )}
                                        {s.courierName && <span>{s.courierName}{s.awbTrackingNo ? ` #${s.awbTrackingNo}` : ''}</span>}
                                        {s.erpChallanStatus && s.erpChallanStatus !== 'NONE' && (
                                            <span
                                                className="px-2 py-0.5 rounded font-bold text-[10px]"
                                                style={{
                                                    background: (s.erpChallanStatus === 'COMPLETED' || s.erpChallanStatus === 'SYNCED') ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)',
                                                    color: (s.erpChallanStatus === 'COMPLETED' || s.erpChallanStatus === 'SYNCED') ? '#059669' : '#d97706',
                                                }}
                                            >
                                                Sample Challan: {s.erpChallanNo || s.erpChallanStatus}
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (isEditing) {
                                                    setEditingId(null)
                                                } else {
                                                    setEditingId(s.id)
                                                    setEditDraft({
                                                        status: s.status || 'REQUESTED',
                                                        buyerFeedback: s.buyerFeedback || '',
                                                        makingCost: String(s.makingCost ?? 0),
                                                        courierCost: String(s.courierCost ?? 0),
                                                        courierName: s.courierName || '',
                                                        awbTrackingNo: s.awbTrackingNo || '',
                                                    })
                                                }
                                            }}
                                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                            style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                        >
                                            {isEditing ? 'Close' : 'Update'}
                                        </button>

                                        {!challanDispatched && (
                                            <button
                                                type="button"
                                                disabled={submitting}
                                                onClick={() => handleDispatchChallan(s.id)}
                                                className="px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.primary }}
                                                title="Send GST Rule 55 zero-value Sample Delivery Challan to TallyPrime or BUSY"
                                            >
                                                <AppIcon name="local_shipping" className="text-[13px]" />
                                                Send Sample Challan
                                            </button>
                                        )}

                                        {(s.status === 'APPROVED' || s.sampleStage === 'GOLDEN_SEALED') && s.status !== 'CONVERTED_TO_BULK' && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setConvertSample(s)
                                                    setConvertDraft({ quantity: '100', unitPrice: '' })
                                                }}
                                                className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                                style={{ background: '#059669' }}
                                            >
                                                <AppIcon name="handshake" className="text-[13px]" />
                                                Convert to Bulk Deal
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {isEditing && (
                                    <div
                                        className="pt-2.5 mt-1 border-t grid grid-cols-1 sm:grid-cols-3 gap-2"
                                        style={{ borderColor: T.borderSubtle }}
                                    >
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Status</label>
                                            <CustomSelect
                                                value={editDraft.status}
                                                onChange={val => setEditDraft(prev => ({ ...prev, status: val }))}
                                            >
                                                {SAMPLE_STATUSES.map(st => (
                                                    <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                                                ))}
                                            </CustomSelect>
                                        </div>
                                        <div className="sm:col-span-2">
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Buyer Feedback</label>
                                            <input
                                                type="text"
                                                value={editDraft.buyerFeedback}
                                                onChange={e => setEditDraft(prev => ({ ...prev, buyerFeedback: e.target.value }))}
                                                placeholder="Buyer comments, fit approval or requested revision..."
                                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Making Cost (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={editDraft.makingCost}
                                                onChange={e => setEditDraft(prev => ({ ...prev, makingCost: e.target.value }))}
                                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Courier Cost (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={editDraft.courierCost}
                                                onChange={e => setEditDraft(prev => ({ ...prev, courierCost: e.target.value }))}
                                                className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div className="flex items-end gap-2">
                                            <button
                                                type="button"
                                                disabled={submitting}
                                                onClick={() => handleSaveEdit(s.id)}
                                                className="px-3 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                                style={{ background: T.primary }}
                                            >
                                                Save Changes
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
