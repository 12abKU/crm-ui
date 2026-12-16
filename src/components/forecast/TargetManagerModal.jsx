import { useState, useMemo } from 'react'
import { T } from '../../constants/theme'
import {
    saveRevenueTarget,
    distributeRevenueTargets,
    deleteRevenueTarget,
} from '../../api/forecast'
import CustomSelect from '../ui/CustomSelect'
import AppIcon from '../ui/AppIcon'
import toast from 'react-hot-toast'

const INDIAN_MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']
const CAL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const fmtInr = (v) => `₹${Math.round(Number(v || 0)).toLocaleString('en-IN')}`

function deriveInitialForUser(targets, uid) {
    const matching = targets.filter((t) => (t.userId ?? null) === uid)
    const months = Array(12).fill('')
    for (let i = 1; i <= 12; i++) {
        const m = matching.find((t) => t.periodType === 'MONTHLY' && t.periodIndex === i)
        if (m) months[i - 1] = String(m.targetAmount)
    }
    const y = matching.find((t) => t.periodType === 'YEARLY' && t.periodIndex === 1)
    return {
        months,
        annual: y ? String(y.targetAmount) : '',
    }
}

export default function TargetManagerModal(props) {
    if (!props.open) return null
    return <TargetManagerModalBody key={`${props.calendarType}-${props.fiscalYear}`} {...props} />
}

function TargetManagerModalBody({
    onClose,
    calendarType,
    fiscalYear,
    fiscalYearLabel,
    pipelineId,
    reps = [],
    targets = [],
    scope,
    onSaved,
}) {
    const defaultUid = scope !== 'COMPANY' && reps.length > 0 ? String(reps[0].id) : ''
    const initial = deriveInitialForUser(targets, defaultUid ? Number(defaultUid) : null)

    const [tab, setTab] = useState('distribute')
    const [targetUserId, setTargetUserId] = useState(defaultUid)
    const [annualAmount, setAnnualAmount] = useState(initial.annual)
    const [monthlyValues, setMonthlyValues] = useState(initial.months)
    const [singlePeriodType, setSinglePeriodType] = useState('QUARTERLY')
    const [singlePeriodIndex, setSinglePeriodIndex] = useState('1')
    const [singleAmount, setSingleAmount] = useState('')
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)

    const monthLabels = useMemo(
        () => (calendarType === 'CALENDAR' ? CAL_MONTHS : INDIAN_MONTHS),
        [calendarType],
    )

    const handleOwnerChange = (e) => {
        const nextVal = e?.target ? e.target.value : e
        setTargetUserId(nextVal)
        const nextInitial = deriveInitialForUser(targets, nextVal ? Number(nextVal) : null)
        setMonthlyValues(nextInitial.months)
        setAnnualAmount(nextInitial.annual)
    }

    const singlePeriodOptions = useMemo(() => {
        if (singlePeriodType === 'MONTHLY') {
            return monthLabels.map((m, idx) => ({ value: String(idx + 1), label: `${m} (${idx + 1})` }))
        }
        if (singlePeriodType === 'QUARTERLY') {
            return [1, 2, 3, 4].map((q) => ({ value: String(q), label: `Q${q}` }))
        }
        if (singlePeriodType === 'HALF_YEARLY') {
            return [1, 2].map((h) => ({ value: String(h), label: `H${h}` }))
        }
        return [{ value: '1', label: `Full Year (${fiscalYearLabel})` }]
    }, [singlePeriodType, monthLabels, fiscalYearLabel])

    const handleSplitEvenly = () => {
        const ann = Number(annualAmount)
        if (!Number.isFinite(ann) || ann < 0) {
            toast.error('Enter a valid non-negative annual target')
            return
        }
        const base = Math.floor((ann / 12) * 100) / 100
        let sum = 0
        const arr = Array.from({ length: 12 }, (_, idx) => {
            if (idx < 11) {
                sum += base
                return String(base)
            }
            return String(Math.round((ann - sum) * 100) / 100)
        })
        setMonthlyValues(arr)
    }

    const handleDistributeSave = async (e) => {
        e.preventDefault()
        setSaving(true)
        try {
            const hasManualMonths = monthlyValues.some((v) => v !== '' && Number(v) >= 0)
            const parsedMonths = monthlyValues.map((v) => (v === '' ? 0 : Number(v)))
            if (hasManualMonths && parsedMonths.some((v) => !Number.isFinite(v) || v < 0)) {
                toast.error('All monthly values must be valid numbers >= 0')
                setSaving(false)
                return
            }
            const annNum = Number(annualAmount || 0)
            if (!hasManualMonths && (!Number.isFinite(annNum) || annNum <= 0)) {
                toast.error('Enter an annual target or monthly quotas')
                setSaving(false)
                return
            }
            await distributeRevenueTargets({
                userId: targetUserId ? Number(targetUserId) : null,
                pipelineId: pipelineId || null,
                calendarType,
                fiscalYear,
                annualTargetAmount: annNum,
                monthlyAmounts: hasManualMonths ? parsedMonths : null,
                notes: notes || null,
            })
            toast.success('Targets saved and synced across Months, Quarters, H1/H2 & Full Year')
            onSaved?.()
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save targets')
        } finally {
            setSaving(false)
        }
    }

    const handleSingleSave = async (e) => {
        e.preventDefault()
        const amt = Number(singleAmount)
        if (!Number.isFinite(amt) || amt < 0) {
            toast.error('Enter a valid target amount')
            return
        }
        setSaving(true)
        try {
            await saveRevenueTarget({
                userId: targetUserId ? Number(targetUserId) : null,
                pipelineId: pipelineId || null,
                calendarType,
                fiscalYear,
                periodType: singlePeriodType,
                periodIndex: Number(singlePeriodIndex),
                targetAmount: amt,
                notes: notes || null,
            })
            toast.success('Target saved')
            setSingleAmount('')
            onSaved?.()
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save target')
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async (id) => {
        try {
            await deleteRevenueTarget(id)
            toast.success('Target removed')
            onSaved?.()
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to delete target')
        }
    }

    const userOptions = [
        ...(scope === 'COMPANY' ? [{ value: '', label: 'Company-Wide Target' }] : []),
        ...reps.map((r) => ({ value: String(r.id), label: `${r.name} (${r.roleLabel})` })),
    ]

    const monthlySumPreview = monthlyValues.reduce((acc, v) => acc + (Number(v) || 0), 0)

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(2, 6, 23, 0.72)', backdropFilter: 'blur(4px)' }}
            onClick={onClose}
        >
            <div
                className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-5 sm:p-6 shadow-2xl"
                style={{ background: T.surface, borderColor: T.border }}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                        <h3 className="text-lg font-black flex items-center gap-2" style={{ color: T.textPrimary }}>
                            <AppIcon name="flag" className="text-[20px]" style={{ color: T.primary }} />
                            Revenue Quotas & Targets ({fiscalYearLabel})
                        </h3>
                        <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                            Set Company or Rep targets for Monthly, Quarterly, Half-Year & Full Year tracking.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer"
                        style={{ borderColor: T.border, color: T.textMuted }}
                    >
                        <AppIcon name="close" className="text-[18px]" />
                    </button>
                </div>

                {/* Scope & Mode Tabs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                            Target Owner / Scope
                        </label>
                        <CustomSelect
                            value={targetUserId}
                            onChange={handleOwnerChange}
                            placeholder="Company-Wide Target"
                        >
                            {userOptions.map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </CustomSelect>
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                            Setup Mode
                        </label>
                        <div className="flex rounded-xl p-1 border" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                            {[
                                { key: 'distribute', label: 'Annual / Monthly Grid' },
                                { key: 'single', label: 'Single Period' },
                                { key: 'list', label: `Saved (${targets.length})` },
                            ].map((t) => (
                                <button
                                    key={t.key}
                                    type="button"
                                    onClick={() => setTab(t.key)}
                                    className="flex-1 text-xs font-bold py-1.5 px-2 rounded-lg transition-all cursor-pointer"
                                    style={
                                        tab === t.key
                                            ? { background: T.primary, color: '#FFFFFF' }
                                            : { color: T.textMuted }
                                    }
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {tab === 'distribute' && (
                    <form onSubmit={handleDistributeSave} className="space-y-4">
                        <div className="flex flex-col sm:flex-row gap-2.5 items-end p-3.5 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                            <div className="flex-1 w-full">
                                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                    Annual Target (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    placeholder="e.g. 12000000"
                                    value={annualAmount}
                                    onChange={(e) => setAnnualAmount(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border text-sm font-semibold outline-none"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleSplitEvenly}
                                className="px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer"
                                style={{ background: T.surface, borderColor: T.primary, color: T.primaryText }}
                            >
                                Split Evenly Across 12 Months
                            </button>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold" style={{ color: T.textSecondary }}>
                                    Monthly Quotas (Auto-rolls up into Q1–Q4, H1–H2 & Year)
                                </span>
                                <span className="text-xs font-extrabold" style={{ color: T.primaryText }}>
                                    Annual Sum: {fmtInr(monthlySumPreview)}
                                </span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                {monthLabels.map((mLabel, idx) => (
                                    <div key={mLabel} className="p-2 rounded-xl border" style={{ borderColor: T.border, background: T.bg }}>
                                        <div className="text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>
                                            {mLabel}
                                        </div>
                                        <input
                                            type="number"
                                            min="0"
                                            step="any"
                                            value={monthlyValues[idx]}
                                            onChange={(e) => {
                                                const copy = [...monthlyValues]
                                                copy[idx] = e.target.value
                                                setMonthlyValues(copy)
                                            }}
                                            placeholder="0"
                                            className="w-full px-2 py-1 rounded-lg border text-xs font-bold outline-none"
                                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                                style={{ borderColor: T.border, color: T.textSecondary }}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="crm-btn-primary text-xs px-4 py-2"
                            >
                                {saving ? 'Saving...' : 'Save & Sync All Periods'}
                            </button>
                        </div>
                    </form>
                )}

                {tab === 'single' && (
                    <form onSubmit={handleSingleSave} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                    Period Type
                                </label>
                                <CustomSelect
                                    value={singlePeriodType}
                                    onChange={(e) => {
                                        setSinglePeriodType(e.target.value)
                                        setSinglePeriodIndex('1')
                                    }}
                                >
                                    <option value="MONTHLY">Monthly</option>
                                    <option value="QUARTERLY">Quarterly (Q1–Q4)</option>
                                    <option value="HALF_YEARLY">Half-Yearly (H1–H2)</option>
                                    <option value="YEARLY">Full Year</option>
                                </CustomSelect>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                    Period Slot
                                </label>
                                <CustomSelect
                                    value={singlePeriodIndex}
                                    onChange={(e) => setSinglePeriodIndex(e.target.value)}
                                >
                                    {singlePeriodOptions.map((o) => (
                                        <option key={o.value} value={o.value}>
                                            {o.label}
                                        </option>
                                    ))}
                                </CustomSelect>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                    Target Amount (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    required
                                    value={singleAmount}
                                    onChange={(e) => setSingleAmount(e.target.value)}
                                    placeholder="e.g. 500000"
                                    className="w-full px-3 py-2 rounded-xl border text-sm font-semibold outline-none"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                Notes (Optional)
                            </label>
                            <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="e.g. Festival Q3 expansion quota"
                                className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                                style={{ borderColor: T.border, color: T.textSecondary }}
                            >
                                Close
                            </button>
                            <button type="submit" disabled={saving} className="crm-btn-primary text-xs px-4 py-2">
                                {saving ? 'Saving...' : 'Save Target'}
                            </button>
                        </div>
                    </form>
                )}

                {tab === 'list' && (
                    <div className="border rounded-xl overflow-hidden" style={{ borderColor: T.border }}>
                        {targets.length === 0 ? (
                            <div className="p-8 text-center text-xs" style={{ color: T.textMuted }}>
                                No targets configured yet for {fiscalYearLabel}. Use Annual / Monthly Grid to set quotas.
                            </div>
                        ) : (
                            <div className="max-h-80 overflow-y-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                            <th className="text-left px-3 py-2 font-bold">Owner</th>
                                            <th className="text-left px-3 py-2 font-bold">Granularity</th>
                                            <th className="text-left px-3 py-2 font-bold">Slot</th>
                                            <th className="text-right px-3 py-2 font-bold">Target</th>
                                            <th className="text-right px-3 py-2 font-bold">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {targets.map((t) => (
                                            <tr key={t.id} className="border-t" style={{ borderColor: T.border }}>
                                                <td className="px-3 py-2 font-semibold" style={{ color: T.textPrimary }}>
                                                    {t.userName}
                                                </td>
                                                <td className="px-3 py-2" style={{ color: T.textMuted }}>{t.periodType}</td>
                                                <td className="px-3 py-2 font-bold" style={{ color: T.textSecondary }}>
                                                    {t.periodType === 'MONTHLY'
                                                        ? monthLabels[(t.periodIndex - 1) % 12] || `#${t.periodIndex}`
                                                        : t.periodType === 'QUARTERLY'
                                                        ? `Q${t.periodIndex}`
                                                        : t.periodType === 'HALF_YEARLY'
                                                        ? `H${t.periodIndex}`
                                                        : 'Full Year'}
                                                </td>
                                                <td className="px-3 py-2 text-right font-bold" style={{ color: T.textPrimary }}>
                                                    {fmtInr(t.targetAmount)}
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(t.id)}
                                                        className="text-rose-500 hover:text-rose-600 font-bold cursor-pointer"
                                                    >
                                                        Remove
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}
