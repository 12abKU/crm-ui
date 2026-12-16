import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import TopBar from '../components/TopBar'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import CustomSelect from '../components/ui/CustomSelect'
import AppIcon from '../components/ui/AppIcon'
import TargetManagerModal from '../components/forecast/TargetManagerModal'
import { T } from '../constants/theme'
import { fetchForecastReport, downloadForecastPdf } from '../api/forecast'
import { downloadForecastExcel } from '../utils/downloadForecastExcel'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../utils/licensing'
import usePermission from '../hooks/usePermission'
import toast from 'react-hot-toast'
import {
    ResponsiveContainer,
    ComposedChart,
    Bar,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    BarChart,
} from 'recharts'

const fmtInr = (val) => `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`
const fmtCompact = (val) => {
    const n = Number(val || 0)
    if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`
    if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`
    if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`
    return `₹${Math.round(n).toLocaleString('en-IN')}`
}

const VIEW_MODES = [
    { key: 'MONTHLY', label: 'Monthly' },
    { key: 'QUARTERLY', label: 'Quarterly' },
    { key: 'HALF_YEARLY', label: 'Half-Year' },
    { key: 'YEARLY', label: 'Full Year' },
]

const CATEGORY_BADGES = {
    WON: { label: 'Closed Won', bg: 'rgba(16,185,129,0.14)', color: '#10B981' },
    ERP_INVOICED: { label: 'ERP Invoiced', bg: 'rgba(5,150,105,0.16)', color: '#059669' },
    COMMIT: { label: 'Commit (≥70%)', bg: 'rgba(79,70,229,0.14)', color: '#6366F1' },
    BEST_CASE: { label: 'Best Case', bg: 'rgba(245,158,11,0.14)', color: '#D97706' },
    PIPELINE: { label: 'Early Pipeline', bg: 'rgba(14,165,233,0.14)', color: '#0284C7' },
    LOST: { label: 'Closed Lost', bg: 'rgba(244,63,94,0.14)', color: '#E11D48' },
}

export default function Forecasting() {
    const navigate = useNavigate()
    const role = useSelector((s) => s.auth.role)
    const entitlements = useSelector((s) => s.auth.entitlements)
    const canExport = usePermission('REPORTS_EXPORT')

    const isSuperAdmin = role === 'SUPER_ADMIN'
    const featureAllowed = isSuperAdmin || isFeatureEnabled(entitlements, 'forecasting')

    const [calendarType, setCalendarType] = useState('INDIAN_FY')
    const [fiscalYear, setFiscalYear] = useState(null)
    const [viewMode, setViewMode] = useState('QUARTERLY')
    const [revenueSource, setRevenueSource] = useState('CRM_WON')
    const [pipelineId, setPipelineId] = useState('')
    const [ownerId, setOwnerId] = useState('')

    const [activeSection, setActiveSection] = useState('periods')
    const [selectedPeriodIndex, setSelectedPeriodIndex] = useState(null)
    const [dealCategoryFilter, setDealCategoryFilter] = useState('ALL')
    const [dealSearch, setDealSearch] = useState('')
    const [targetModalOpen, setTargetModalOpen] = useState(false)

    const [report, setReport] = useState(null)
    const [loading, setLoading] = useState(true)
    const [exportingPdf, setExportingPdf] = useState(false)
    const [exportingExcel, setExportingExcel] = useState(false)

    const queryParams = useMemo(
        () => ({
            calendarType,
            ...(fiscalYear ? { fiscalYear } : {}),
            viewMode,
            revenueSource,
            ...(pipelineId ? { pipelineId: Number(pipelineId) } : {}),
            ...(ownerId ? { ownerId: Number(ownerId) } : {}),
        }),
        [calendarType, fiscalYear, viewMode, revenueSource, pipelineId, ownerId],
    )

    const loadForecast = useCallback(() => {
        if (!featureAllowed) return Promise.resolve()
        setLoading(true)
        return fetchForecastReport(queryParams)
            .then((data) => {
                setReport(data)
            })
            .catch((err) => {
                if (err?.response?.status === 402) {
                    const meta = resolveFeatureMeta(entitlements, 'forecasting', 'Revenue Forecasting & Reports')
                    triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                } else {
                    toast.error(err?.response?.data?.message || 'Failed to load forecast report')
                }
            })
            .finally(() => setLoading(false))
    }, [featureAllowed, queryParams, entitlements])

    useEffect(() => {
        if (!featureAllowed) return undefined
        let cancelled = false
        fetchForecastReport(queryParams)
            .then((data) => {
                if (!cancelled) setReport(data)
            })
            .catch((err) => {
                if (cancelled) return
                if (err?.response?.status === 402) {
                    const meta = resolveFeatureMeta(entitlements, 'forecasting', 'Revenue Forecasting & Reports')
                    triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                } else {
                    toast.error(err?.response?.data?.message || 'Failed to load forecast report')
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [featureAllowed, queryParams, entitlements])

    const handleCalendarSwitch = (nextCal) => {
        if (nextCal === calendarType) return
        setCalendarType(nextCal)
        setFiscalYear(null)
        setSelectedPeriodIndex(null)
    }

    const handleExportPdf = async () => {
        if (!canExport) {
            toast.error('Reports export permission is required')
            return
        }
        setExportingPdf(true)
        try {
            await downloadForecastPdf(queryParams)
        } catch (err) {
            toast.error(err?.response?.data?.message || 'PDF export failed')
        } finally {
            setExportingPdf(false)
        }
    }

    const handleExportExcel = async () => {
        if (!canExport) {
            toast.error('Reports export permission is required')
            return
        }
        if (!report) return
        setExportingExcel(true)
        try {
            await downloadForecastExcel(report)
        } catch {
            toast.error('Excel export failed')
        } finally {
            setExportingExcel(false)
        }
    }

    const filteredDeals = useMemo(() => {
        const list = report?.deals || []
        return list.filter((d) => {
            if (selectedPeriodIndex && d.periodIndex !== selectedPeriodIndex) return false
            if (dealCategoryFilter === 'AT_RISK' && !d.atRisk) return false
            if (dealCategoryFilter !== 'ALL' && dealCategoryFilter !== 'AT_RISK' && d.category !== dealCategoryFilter) {
                return false
            }
            if (dealSearch.trim()) {
                const q = dealSearch.toLowerCase()
                const hit =
                    (d.title || '').toLowerCase().includes(q) ||
                    (d.accountName || '').toLowerCase().includes(q) ||
                    (d.ownerName || '').toLowerCase().includes(q)
                if (!hit) return false
            }
            return true
        })
    }, [report?.deals, selectedPeriodIndex, dealCategoryFilter, dealSearch])

    if (!featureAllowed) {
        const meta = resolveFeatureMeta(entitlements, 'forecasting', 'Revenue Forecasting & Reports')
        return (
            <div className="min-h-screen" style={{ background: T.bg }}>
                <TopBar />
                <main className="p-4 md:p-8 max-w-4xl mx-auto">
                    <div
                        className="rounded-3xl border p-8 text-center"
                        style={{ background: T.surface, borderColor: T.border }}
                    >
                        <div
                            className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-4"
                            style={{ background: T.primaryDim, color: T.primaryText }}
                        >
                            <AppIcon name="lock" className="text-[28px]" />
                        </div>
                        <h2 className="text-xl font-black mb-2" style={{ color: T.textPrimary }}>
                            Upgrade Required: {meta.label}
                        </h2>
                        <p className="text-sm mb-5 max-w-lg mx-auto" style={{ color: T.textMuted }}>
                            Unlock Monthly, Quarterly, Half-Year & Full-Year weighted pipeline forecasting, historical run-rate trends, team quotas, and PDF/Excel executive exports.
                        </p>
                        <button
                            type="button"
                            onClick={() => triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })}
                            className="crm-btn-primary text-sm px-6 py-2.5"
                        >
                            View Upgrade Plans
                        </button>
                    </div>
                </main>
            </div>
        )
    }

    const meta = report?.metadata || {}
    const kpis = report?.kpis || {}
    const periods = report?.periods || []
    const repLeaderboard = report?.repLeaderboard || []
    const stageBreakdown = report?.stageBreakdown || []
    const lossReasons = report?.lossReasons || []
    const topAccounts = report?.topAccounts || []

    const chartData = periods.map((p) => ({
        periodIndex: p.periodIndex,
        name: p.key,
        fullLabel: p.label,
        Actual: Math.round(p.actualRevenue || 0),
        'Weighted Open': Math.round(p.weightedPipelineAmount || 0),
        Target: Math.round(p.targetAmount || 0),
        'Run-Rate Pace': Math.round(p.runRateProjection || 0),
    }))

    const selectedPeriodObj = selectedPeriodIndex
        ? periods.find((p) => p.periodIndex === selectedPeriodIndex)
        : null

    return (
        <div className="min-h-screen min-w-0" style={{ background: T.bg }}>
            <TopBar />
            <main className="p-3 sm:p-4 md:p-8 min-w-0">
                <PageHeroBanner
                    icon="trending_up"
                    title="Forecasting & Revenue Reports"
                    subtitle={`${meta.fiscalYearLabel || 'Fiscal Year'} · ${
                        revenueSource === 'ERP_INVOICED'
                            ? `${meta.activeErp === 'BUSY_ERP' ? 'BUSY ERP' : 'TallyPrime'} Invoiced Actuals`
                            : 'CRM Closed Won Actuals'
                    } + Weighted Pipeline + Historical Run-Rate`}
                    stats={[
                        {
                            label: 'Weighted Forecast',
                            value: loading ? '...' : fmtCompact(kpis.weightedForecast),
                            icon: 'trending_up',
                            color: '#38BDF8',
                        },
                        {
                            label: 'Target Attainment',
                            value: loading ? '...' : `${kpis.projectedAttainmentPct || 0}%`,
                            icon: 'flag',
                            color: '#34D399',
                        },
                        {
                            label: 'Win Rate',
                            value: loading ? '...' : `${kpis.winRatePct || 0}%`,
                            icon: 'check_circle',
                            color: '#FBBF24',
                        },
                    ]}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            {meta.canManageTargets && (
                                <button
                                    type="button"
                                    onClick={() => setTargetModalOpen(true)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border"
                                    style={{
                                        background: 'rgba(255,255,255,0.14)',
                                        borderColor: 'rgba(255,255,255,0.28)',
                                        color: '#FFFFFF',
                                    }}
                                >
                                    <AppIcon name="flag" className="text-[16px]" />
                                    Set Targets
                                </button>
                            )}
                            {canExport && (
                                <>
                                    <button
                                        type="button"
                                        onClick={handleExportExcel}
                                        disabled={loading || exportingExcel}
                                        className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border"
                                        style={{
                                            background: 'rgba(16,185,129,0.22)',
                                            borderColor: 'rgba(52,211,153,0.45)',
                                            color: '#FFFFFF',
                                        }}
                                    >
                                        <AppIcon name="table_view" className="text-[16px]" />
                                        {exportingExcel ? 'Exporting...' : 'Excel'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleExportPdf}
                                        disabled={loading || exportingPdf}
                                        className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border"
                                        style={{
                                            background: 'rgba(255,255,255,0.92)',
                                            borderColor: '#FFFFFF',
                                            color: '#0F172A',
                                        }}
                                    >
                                        <AppIcon name="picture_as_pdf" className="text-[16px]" />
                                        {exportingPdf ? 'Generating...' : 'PDF'}
                                    </button>
                                </>
                            )}
                        </div>
                    }
                />

                {/* ── Control Bar ───────────────────────────────────── */}
                <div
                    className="rounded-2xl border p-3 sm:p-4 mb-6 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
                    style={{ background: T.surface, borderColor: T.border }}
                >
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Period Granularity Switcher */}
                        <div
                            className="inline-flex rounded-xl p-1 border"
                            style={{ background: T.surfaceHigh, borderColor: T.border }}
                        >
                            {VIEW_MODES.map((m) => (
                                <button
                                    key={m.key}
                                    type="button"
                                    onClick={() => {
                                        setViewMode(m.key)
                                        setSelectedPeriodIndex(null)
                                    }}
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
                                    style={
                                        viewMode === m.key
                                            ? { background: T.primary, color: '#FFFFFF', boxShadow: '0 2px 8px rgba(79,70,229,0.28)' }
                                            : { color: T.textMuted }
                                    }
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>

                        {/* Indian FY vs Calendar Toggle */}
                        <div
                            className="inline-flex rounded-xl p-1 border"
                            style={{ background: T.surfaceHigh, borderColor: T.border }}
                        >
                            {[
                                { key: 'INDIAN_FY', label: 'Indian FY (Apr–Mar)' },
                                { key: 'CALENDAR', label: 'Calendar (Jan–Dec)' },
                            ].map((c) => (
                                <button
                                    key={c.key}
                                    type="button"
                                    onClick={() => handleCalendarSwitch(c.key)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
                                    style={
                                        calendarType === c.key
                                            ? { background: T.surface, color: T.primaryText, boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }
                                            : { color: T.textMuted }
                                    }
                                >
                                    {c.label}
                                </button>
                            ))}
                        </div>

                        {/* Actual Revenue Source Toggle */}
                        <div
                            className="inline-flex rounded-xl p-1 border"
                            style={{ background: T.surfaceHigh, borderColor: T.border }}
                        >
                            {[
                                { key: 'CRM_WON', label: 'CRM Won' },
                                {
                                    key: 'ERP_INVOICED',
                                    label: meta.activeErp === 'BUSY_ERP' ? 'BUSY Invoiced' : 'Tally/ERP Invoiced',
                                },
                            ].map((s) => (
                                <button
                                    key={s.key}
                                    type="button"
                                    onClick={() => setRevenueSource(s.key)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer"
                                    style={
                                        revenueSource === s.key
                                            ? { background: T.surface, color: '#10B981', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }
                                            : { color: T.textMuted }
                                    }
                                >
                                    {s.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="w-36">
                            <CustomSelect
                                value={String(fiscalYear || meta.fiscalYear || '')}
                                onChange={(e) => {
                                    setFiscalYear(Number(e.target.value))
                                    setSelectedPeriodIndex(null)
                                }}
                                placeholder="Select Year"
                            >
                                {(meta.availableYears || []).map((y) => (
                                    <option key={y.year} value={String(y.year)}>
                                        {y.label}
                                    </option>
                                ))}
                            </CustomSelect>
                        </div>
                        <div className="w-44">
                            <CustomSelect
                                value={pipelineId}
                                onChange={(e) => setPipelineId(e.target.value)}
                                placeholder="All Pipelines"
                            >
                                <option value="">All Pipelines</option>
                                {(meta.pipelines || []).map((p) => (
                                    <option key={p.id} value={String(p.id)}>
                                        {p.name}
                                    </option>
                                ))}
                            </CustomSelect>
                        </div>
                        {meta.scope !== 'OWNED_ONLY' && (
                            <div className="w-44">
                                <CustomSelect
                                    value={ownerId}
                                    onChange={(e) => setOwnerId(e.target.value)}
                                    placeholder="All Team Members"
                                >
                                    <option value="">All Team Members</option>
                                    {(meta.reps || []).map((r) => (
                                        <option key={r.id} value={String(r.id)}>
                                            {r.name}
                                        </option>
                                    ))}
                                </CustomSelect>
                            </div>
                        )}
                    </div>
                </div>

                {/* ── 6 Executive KPI Cards ────────────────────────── */}
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
                    <KpiCard
                        icon="flag"
                        color="#6366F1"
                        label="Target Quota"
                        value={loading ? '...' : fmtCompact(kpis.targetAmount)}
                        sub={
                            kpis.targetAmount > 0
                                ? kpis.gapToTarget > 0
                                    ? `Gap: ${fmtCompact(kpis.gapToTarget)}`
                                    : 'On Track'
                                : 'No target set'
                        }
                        onClick={meta.canManageTargets ? () => setTargetModalOpen(true) : undefined}
                    />
                    <KpiCard
                        icon="payments"
                        color="#10B981"
                        label={revenueSource === 'ERP_INVOICED' ? 'ERP Invoiced' : 'Closed Won'}
                        value={loading ? '...' : fmtCompact(kpis.actualRevenue)}
                        sub={
                            revenueSource === 'ERP_INVOICED'
                                ? `${kpis.erpInvoicedCount || 0} inv · CRM Won ${fmtCompact(kpis.crmWonAmount)}`
                                : `${kpis.crmWonCount || 0} won · ERP ${fmtCompact(kpis.erpInvoicedAmount)}`
                        }
                    />
                    <KpiCard
                        icon="trending_up"
                        color="#3B82F6"
                        label="Weighted Forecast"
                        value={loading ? '...' : fmtCompact(kpis.weightedForecast)}
                        sub={`Open Weighted: ${fmtCompact(kpis.weightedPipelineAmount)}`}
                    />
                    <KpiCard
                        icon="handshake"
                        color="#F59E0B"
                        label="Commit & Best Case"
                        value={loading ? '...' : fmtCompact(kpis.bestCaseForecast)}
                        sub={`Commit ≥70%: ${fmtCompact(kpis.commitAmount)}`}
                    />
                    <KpiCard
                        icon="schedule"
                        color="#8B5CF6"
                        label="Run-Rate Pace"
                        value={loading ? '...' : fmtCompact(kpis.runRateYearEndProjection)}
                        sub={`${fmtCompact(kpis.avgMonthlyRunRate)}/mo historical`}
                    />
                    <KpiCard
                        icon="warning"
                        color="#F43F5E"
                        label="At-Risk Pipeline"
                        value={loading ? '...' : fmtCompact(kpis.atRiskAmount)}
                        sub={`${kpis.atRiskCount || 0} deals · ${kpis.overdueOpenCount || 0} overdue`}
                        onClick={() => {
                            setDealCategoryFilter('AT_RISK')
                            setActiveSection('deals')
                        }}
                    />
                </div>

                {/* ── Pipeline Coverage Insight Callout (when Target > Weighted Forecast) ── */}
                {!loading && kpis.targetAmount > 0 && kpis.gapToTarget > 0 && (
                    <div
                        className="rounded-2xl border px-4 py-3 mb-6 flex flex-wrap items-center justify-between gap-3"
                        style={{
                            background: 'rgba(245, 158, 11, 0.08)',
                            borderColor: 'rgba(245, 158, 11, 0.32)',
                        }}
                    >
                        <div className="flex items-center gap-2.5 text-xs">
                            <AppIcon name="info" className="text-[18px] text-amber-500 shrink-0" />
                            <span style={{ color: T.textPrimary }}>
                                <strong>Pipeline Coverage Advisory:</strong> Projected forecast is{' '}
                                <strong>{fmtInr(kpis.gapToTarget)}</strong> below target. At your{' '}
                                <strong>{kpis.winRatePct || 30}%</strong> win rate, you need roughly{' '}
                                <strong>{fmtInr(kpis.requiredNewPipeline)}</strong> in fresh qualified pipeline to close the gap.
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate('/deals')}
                            className="text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                            style={{ background: T.surface, color: T.primaryText, border: `1px solid ${T.border}` }}
                        >
                            Open Deals Board →
                        </button>
                    </div>
                )}

                {/* ── Section Tabs ─────────────────────────────────── */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div
                        className="inline-flex flex-wrap rounded-2xl p-1 border gap-1"
                        style={{ background: T.surface, borderColor: T.border }}
                    >
                        {[
                            { key: 'periods', label: 'Forecast & Periods', icon: 'trending_up' },
                            { key: 'reps', label: `Rep Leaderboard (${repLeaderboard.length})`, icon: 'groups' },
                            { key: 'health', label: 'Pipeline & Loss Reports', icon: 'business' },
                            { key: 'deals', label: `Deals & Risk Drilldown (${filteredDeals.length})`, icon: 'handshake' },
                        ].map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => setActiveSection(t.key)}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                style={
                                    activeSection === t.key
                                        ? { background: T.primary, color: '#FFFFFF' }
                                        : { color: T.textMuted }
                                }
                            >
                                <AppIcon name={t.icon} className="text-[16px]" />
                                {t.label}
                            </button>
                        ))}
                    </div>

                    {selectedPeriodObj && (
                        <div
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold"
                            style={{ background: T.primaryDim, borderColor: T.primary, color: T.primaryText }}
                        >
                            <span>Filtered Period: {selectedPeriodObj.label}</span>
                            <button
                                type="button"
                                onClick={() => setSelectedPeriodIndex(null)}
                                className="cursor-pointer hover:opacity-75"
                            >
                                <AppIcon name="close" className="text-[14px]" />
                            </button>
                        </div>
                    )}
                </div>

                {/* ── TAB 1: FORECAST & PERIOD BREAKDOWN ────────────── */}
                {activeSection === 'periods' && (
                    <div className="space-y-6">
                        <div
                            className="rounded-2xl border p-4 sm:p-5"
                            style={{ background: T.surface, borderColor: T.border }}
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                                <div>
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                        {meta.fiscalYearLabel} — Revenue Forecast vs Target & Run-Rate ({viewMode})
                                    </h3>
                                    <p className="text-xs" style={{ color: T.textMuted }}>
                                        Click any period bar below to drill down into the deals scheduled for that period.
                                    </p>
                                </div>
                            </div>

                            {loading ? (
                                <div className="h-72 rounded-xl animate-pulse" style={{ background: T.surfaceHigh }} />
                            ) : (
                                <div className="w-full h-80">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <ComposedChart
                                            data={chartData}
                                            margin={{ top: 10, right: 16, left: 4, bottom: 5 }}
                                            onClick={(state) => {
                                                const p = state?.activePayload?.[0]?.payload
                                                if (p?.periodIndex) {
                                                    setSelectedPeriodIndex(p.periodIndex)
                                                    setActiveSection('deals')
                                                }
                                            }}
                                        >
                                            <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
                                            <XAxis dataKey="name" stroke={T.textMuted} fontSize={11} />
                                            <YAxis
                                                stroke={T.textMuted}
                                                fontSize={11}
                                                tickFormatter={(v) => fmtCompact(v)}
                                            />
                                            <Tooltip
                                                formatter={(value, name) => [fmtInr(value), name]}
                                                labelFormatter={(l, payload) => payload?.[0]?.payload?.fullLabel || l}
                                                contentStyle={{
                                                    background: T.surface,
                                                    borderColor: T.border,
                                                    borderRadius: 12,
                                                    fontSize: 12,
                                                    color: T.textPrimary,
                                                }}
                                            />
                                            <Legend wrapperStyle={{ fontSize: 12 }} />
                                            <Bar dataKey="Actual" stackId="fc" fill="#10B981" radius={[0, 0, 4, 4]} />
                                            <Bar dataKey="Weighted Open" stackId="fc" fill="#6366F1" radius={[6, 6, 0, 0]} />
                                            <Line
                                                type="monotone"
                                                dataKey="Target"
                                                stroke="#F59E0B"
                                                strokeWidth={2.5}
                                                strokeDasharray="6 4"
                                                dot={{ r: 4 }}
                                            />
                                            <Line
                                                type="monotone"
                                                dataKey="Run-Rate Pace"
                                                stroke="#8B5CF6"
                                                strokeWidth={2}
                                                dot={{ r: 3 }}
                                            />
                                        </ComposedChart>
                                    </ResponsiveContainer>
                                </div>
                            )}
                        </div>

                        {/* Period Matrix Table */}
                        <div
                            className="rounded-2xl border overflow-hidden"
                            style={{ background: T.surface, borderColor: T.border }}
                        >
                            <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: T.border }}>
                                <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                    Period-by-Period Forecast Breakdown
                                </h3>
                                <span className="text-xs" style={{ color: T.textMuted }}>
                                    Weighted = Actual + Σ(Open × Stage Prob)
                                </span>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                            <th className="text-left px-4 py-3 font-bold">Period</th>
                                            <th className="text-right px-3 py-3 font-bold">Target</th>
                                            <th className="text-right px-3 py-3 font-bold">Actual</th>
                                            <th className="text-right px-3 py-3 font-bold">Commit (≥70%)</th>
                                            <th className="text-right px-3 py-3 font-bold">Best Case</th>
                                            <th className="text-right px-3 py-3 font-bold">Weighted Forecast</th>
                                            <th className="text-right px-3 py-3 font-bold">Run-Rate Pace</th>
                                            <th className="text-right px-3 py-3 font-bold">Open Pipeline</th>
                                            <th className="text-right px-4 py-3 font-bold">Attainment</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {periods.map((p) => {
                                            const pct = Math.min(100, Math.round(p.projectedAttainmentPct || 0))
                                            return (
                                                <tr
                                                    key={p.periodIndex}
                                                    onClick={() => {
                                                        setSelectedPeriodIndex(p.periodIndex)
                                                        setActiveSection('deals')
                                                    }}
                                                    className="border-t cursor-pointer transition-colors hover:bg-indigo-500/[0.04]"
                                                    style={{ borderColor: T.border }}
                                                >
                                                    <td className="px-4 py-3 font-bold" style={{ color: T.textPrimary }}>
                                                        <div className="flex items-center gap-2">
                                                            <span>{p.label}</span>
                                                            {p.status === 'CURRENT' && (
                                                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-indigo-500/15 text-indigo-500">
                                                                    LIVE
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-semibold" style={{ color: T.textSecondary }}>
                                                        {fmtInr(p.targetAmount)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-bold text-emerald-500">
                                                        {fmtInr(p.actualRevenue)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-semibold" style={{ color: T.textSecondary }}>
                                                        {fmtInr(p.commitAmount)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-semibold" style={{ color: T.textSecondary }}>
                                                        {fmtInr(p.bestCaseForecast)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-black" style={{ color: T.primaryText }}>
                                                        {fmtInr(p.weightedForecast)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-semibold text-violet-500">
                                                        {fmtInr(p.runRateProjection)}
                                                    </td>
                                                    <td className="px-3 py-3 text-right" style={{ color: T.textMuted }}>
                                                        {fmtInr(p.totalOpenPipeline)}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex items-center justify-end gap-2">
                                                            <div className="w-16 h-1.5 rounded-full overflow-hidden" style={{ background: T.surfaceHigh }}>
                                                                <div
                                                                    className="h-full rounded-full"
                                                                    style={{
                                                                        width: `${pct}%`,
                                                                        background: pct >= 90 ? '#10B981' : pct >= 60 ? '#6366F1' : '#F59E0B',
                                                                    }}
                                                                />
                                                            </div>
                                                            <span className="font-bold w-11 text-right" style={{ color: T.textPrimary }}>
                                                                {p.projectedAttainmentPct}%
                                                            </span>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* ── TAB 2: REP LEADERBOARD ──────────────────────── */}
                {activeSection === 'reps' && (
                    <div
                        className="rounded-2xl border overflow-hidden"
                        style={{ background: T.surface, borderColor: T.border }}
                    >
                        <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: T.border }}>
                            <div>
                                <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                    Sales Representative Quota & Forecast Leaderboard
                                </h3>
                                <p className="text-xs" style={{ color: T.textMuted }}>
                                    Click any rep to filter the entire report to their pipeline and quota.
                                </p>
                            </div>
                        </div>
                        {repLeaderboard.length === 0 ? (
                            <div className="p-10 text-center text-xs" style={{ color: T.textMuted }}>
                                No rep activity or quotas found for {meta.fiscalYearLabel}.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                            <th className="text-left px-4 py-3 font-bold">Rep</th>
                                            <th className="text-right px-3 py-3 font-bold">Annual Quota</th>
                                            <th className="text-right px-3 py-3 font-bold">Actual Won</th>
                                            <th className="text-right px-3 py-3 font-bold">Weighted Forecast</th>
                                            <th className="text-right px-3 py-3 font-bold">Commit (≥70%)</th>
                                            <th className="text-right px-3 py-3 font-bold">Open / Won / Lost</th>
                                            <th className="text-right px-3 py-3 font-bold">Win Rate</th>
                                            <th className="text-right px-3 py-3 font-bold">Avg Cycle</th>
                                            <th className="text-right px-4 py-3 font-bold">Attain %</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {repLeaderboard.map((rep) => (
                                            <tr
                                                key={rep.userId}
                                                onClick={() => {
                                                    setOwnerId(String(rep.userId))
                                                    setActiveSection('periods')
                                                }}
                                                className="border-t cursor-pointer hover:bg-indigo-500/[0.04]"
                                                style={{ borderColor: T.border }}
                                            >
                                                <td className="px-4 py-3">
                                                    <div className="font-bold" style={{ color: T.textPrimary }}>{rep.name}</div>
                                                    <div className="text-[11px]" style={{ color: T.textMuted }}>{rep.roleLabel}</div>
                                                </td>
                                                <td className="px-3 py-3 text-right font-semibold" style={{ color: T.textSecondary }}>
                                                    {fmtInr(rep.targetAmount)}
                                                </td>
                                                <td className="px-3 py-3 text-right font-bold text-emerald-500">
                                                    {fmtInr(rep.actualRevenue)}
                                                </td>
                                                <td className="px-3 py-3 text-right font-black" style={{ color: T.primaryText }}>
                                                    {fmtInr(rep.weightedForecast)}
                                                </td>
                                                <td className="px-3 py-3 text-right" style={{ color: T.textSecondary }}>
                                                    {fmtInr(rep.commitAmount)}
                                                </td>
                                                <td className="px-3 py-3 text-right font-semibold" style={{ color: T.textMuted }}>
                                                    {rep.openDealsCount} / {rep.wonDealsCount} / {rep.lostDealsCount}
                                                </td>
                                                <td className="px-3 py-3 text-right font-bold" style={{ color: T.textPrimary }}>
                                                    {rep.winRatePct}%
                                                </td>
                                                <td className="px-3 py-3 text-right" style={{ color: T.textMuted }}>
                                                    {rep.avgCycleDays}d
                                                </td>
                                                <td className="px-4 py-3 text-right font-black" style={{ color: T.textPrimary }}>
                                                    {rep.projectedAttainmentPct}%
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ── TAB 3: PIPELINE HEALTH & ANALYTICS REPORTS ───── */}
                {activeSection === 'health' && (
                    <div className="space-y-6">
                        {/* Lead Funnel + Sales Cycle Strip */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                            <KpiCard icon="person_search" color="#3B82F6" label="Leads Created" value={kpis.leadsCreatedInPeriod || 0} sub="In Fiscal Year" />
                            <KpiCard icon="check_circle" color="#10B981" label="Leads Converted" value={kpis.leadsConvertedInPeriod || 0} sub={`${kpis.leadToDealConversionPct || 0}% conversion`} />
                            <KpiCard icon="payments" color="#6366F1" label="Avg Deal Size" value={fmtCompact(kpis.avgDealSize)} sub="Closed Won avg" />
                            <KpiCard icon="schedule" color="#F59E0B" label="Avg Sales Cycle" value={`${kpis.avgSalesCycleDays || 0} days`} sub="Creation to Won" />
                        </div>

                        {/* Stage Conversion & Weighted Funnel */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            <div className="rounded-2xl border p-5" style={{ background: T.surface, borderColor: T.border }}>
                                <h3 className="text-sm font-black mb-4" style={{ color: T.textPrimary }}>
                                    Stage Value vs Weighted Value
                                </h3>
                                {stageBreakdown.length === 0 ? (
                                    <div className="py-12 text-center text-xs" style={{ color: T.textMuted }}>No deal stages in range</div>
                                ) : (
                                    <div className="h-64">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={stageBreakdown} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                                                <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
                                                <XAxis dataKey="label" stroke={T.textMuted} fontSize={10} />
                                                <YAxis stroke={T.textMuted} fontSize={10} tickFormatter={(v) => fmtCompact(v)} />
                                                <Tooltip
                                                    formatter={(v, name) => [fmtInr(v), name]}
                                                    contentStyle={{ background: T.surface, borderColor: T.border, borderRadius: 10, fontSize: 12 }}
                                                />
                                                <Legend wrapperStyle={{ fontSize: 11 }} />
                                                <Bar dataKey="totalAmount" name="Raw Total" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                                                <Bar dataKey="weightedAmount" name="Weighted" fill="#6366F1" radius={[4, 4, 0, 0]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                )}
                            </div>

                            <div className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                                <div className="px-5 py-4 border-b" style={{ borderColor: T.border }}>
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Stage Velocity & Weight Matrix</h3>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                                <th className="text-left px-4 py-2.5 font-bold">Stage</th>
                                                <th className="text-right px-3 py-2.5 font-bold">Deals</th>
                                                <th className="text-right px-3 py-2.5 font-bold">Prob</th>
                                                <th className="text-right px-3 py-2.5 font-bold">Avg Age</th>
                                                <th className="text-right px-4 py-2.5 font-bold">Weighted ₹</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {stageBreakdown.map((s) => (
                                                <tr key={s.stageKey} className="border-t" style={{ borderColor: T.border }}>
                                                    <td className="px-4 py-2.5 font-bold" style={{ color: T.textPrimary }}>{s.label}</td>
                                                    <td className="px-3 py-2.5 text-right">{s.dealCount}</td>
                                                    <td className="px-3 py-2.5 text-right">{Math.round((s.probability || 0) * 100)}%</td>
                                                    <td className="px-3 py-2.5 text-right" style={{ color: T.textMuted }}>{s.avgDaysInStage}d</td>
                                                    <td className="px-4 py-2.5 text-right font-bold" style={{ color: T.primaryText }}>{fmtInr(s.weightedAmount)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        {/* Top Accounts & Loss Reasons */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            <div className="rounded-2xl border p-5" style={{ background: T.surface, borderColor: T.border }}>
                                <h3 className="text-sm font-black mb-3" style={{ color: T.textPrimary }}>Top Revenue Accounts</h3>
                                {topAccounts.length === 0 ? (
                                    <p className="text-xs py-6 text-center" style={{ color: T.textMuted }}>No won account revenue yet in this period.</p>
                                ) : (
                                    <div className="space-y-2.5">
                                        {topAccounts.map((acc) => (
                                            <div key={acc.id || acc.label} className="flex items-center justify-between gap-3 text-xs">
                                                <button
                                                    type="button"
                                                    onClick={() => acc.id && navigate(`/accounts/${acc.id}`)}
                                                    className="font-bold text-left hover:underline cursor-pointer truncate"
                                                    style={{ color: T.textPrimary }}
                                                >
                                                    {acc.label} <span className="font-normal" style={{ color: T.textMuted }}>({acc.count} deals)</span>
                                                </button>
                                                <div className="font-black shrink-0 text-emerald-500">
                                                    {fmtInr(acc.amount)} <span className="font-normal text-[11px]" style={{ color: T.textMuted }}>({acc.sharePct}%)</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="rounded-2xl border p-5" style={{ background: T.surface, borderColor: T.border }}>
                                <h3 className="text-sm font-black mb-3" style={{ color: T.textPrimary }}>Closed Lost Reason Analysis</h3>
                                {lossReasons.length === 0 ? (
                                    <p className="text-xs py-6 text-center" style={{ color: T.textMuted }}>No lost deals recorded in this period.</p>
                                ) : (
                                    <div className="space-y-3">
                                        {lossReasons.map((lr) => (
                                            <div key={lr.label}>
                                                <div className="flex justify-between text-xs mb-1">
                                                    <span className="font-bold" style={{ color: T.textPrimary }}>
                                                        {lr.label} ({lr.count})
                                                    </span>
                                                    <span className="font-bold text-rose-500">
                                                        {fmtInr(lr.amount)} ({lr.sharePct}%)
                                                    </span>
                                                </div>
                                                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: T.surfaceHigh }}>
                                                    <div className="h-full bg-rose-500 rounded-full" style={{ width: `${Math.min(100, lr.sharePct)}%` }} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* ── TAB 4: DEALS & RISK DRILLDOWN ───────────────── */}
                {activeSection === 'deals' && (
                    <div
                        className="rounded-2xl border overflow-hidden"
                        style={{ background: T.surface, borderColor: T.border }}
                    >
                        <div className="p-4 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-3" style={{ borderColor: T.border }}>
                            <div className="flex flex-wrap gap-1.5">
                                {[
                                    { key: 'ALL', label: 'All Deals' },
                                    { key: 'AT_RISK', label: `At Risk (${kpis.atRiskCount || 0})` },
                                    { key: 'COMMIT', label: 'Commit' },
                                    { key: 'BEST_CASE', label: 'Best Case' },
                                    { key: 'PIPELINE', label: 'Early Pipeline' },
                                    { key: 'WON', label: 'Won' },
                                    { key: 'ERP_INVOICED', label: 'ERP Invoiced' },
                                    { key: 'LOST', label: 'Lost' },
                                ].map((f) => (
                                    <button
                                        key={f.key}
                                        type="button"
                                        onClick={() => setDealCategoryFilter(f.key)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border"
                                        style={
                                            dealCategoryFilter === f.key
                                                ? { background: T.primary, borderColor: T.primary, color: '#FFFFFF' }
                                                : { background: T.surfaceHigh, borderColor: T.border, color: T.textSecondary }
                                        }
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                            <input
                                type="text"
                                value={dealSearch}
                                onChange={(e) => setDealSearch(e.target.value)}
                                placeholder="Search deal, account, or owner..."
                                className="px-3 py-1.5 rounded-xl border text-xs w-full lg:w-64 outline-none"
                                style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>

                        {filteredDeals.length === 0 ? (
                            <div className="p-10 text-center text-xs" style={{ color: T.textMuted }}>
                                No deals match the selected period/category filter.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                            <th className="text-left px-4 py-3 font-bold">Deal & Account</th>
                                            <th className="text-left px-3 py-3 font-bold">Owner</th>
                                            <th className="text-left px-3 py-3 font-bold">Category</th>
                                            <th className="text-left px-3 py-3 font-bold">Stage / Prob</th>
                                            <th className="text-right px-3 py-3 font-bold">Value</th>
                                            <th className="text-right px-3 py-3 font-bold">Weighted</th>
                                            <th className="text-left px-3 py-3 font-bold">Close / Inv Date</th>
                                            <th className="text-left px-4 py-3 font-bold">Risk Signals</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredDeals.map((d) => {
                                            const badge = CATEGORY_BADGES[d.category] || CATEGORY_BADGES.PIPELINE
                                            return (
                                                <tr
                                                    key={d.id}
                                                    onClick={() => navigate(`/deals?dealId=${d.id}`)}
                                                    className="border-t cursor-pointer hover:bg-indigo-500/[0.04]"
                                                    style={{ borderColor: T.border }}
                                                >
                                                    <td className="px-4 py-3">
                                                        <div className="font-bold" style={{ color: T.textPrimary }}>{d.title}</div>
                                                        <div className="text-[11px]" style={{ color: T.textMuted }}>{d.accountName}</div>
                                                    </td>
                                                    <td className="px-3 py-3 font-semibold" style={{ color: T.textSecondary }}>{d.ownerName}</td>
                                                    <td className="px-3 py-3">
                                                        <span
                                                            className="px-2 py-0.5 rounded-full text-[10px] font-black whitespace-nowrap"
                                                            style={{ background: badge.bg, color: badge.color }}
                                                        >
                                                            {badge.label}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-3">
                                                        <div className="font-semibold" style={{ color: T.textPrimary }}>{d.stageLabel}</div>
                                                        <div className="text-[11px]" style={{ color: T.textMuted }}>
                                                            {Math.round((d.probability || 0) * 100)}% · {d.daysInCurrentStage}d in stage
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 text-right font-bold" style={{ color: T.textPrimary }}>{fmtInr(d.amount)}</td>
                                                    <td className="px-3 py-3 text-right font-bold" style={{ color: T.primaryText }}>{fmtInr(d.weightedAmount)}</td>
                                                    <td className="px-3 py-3" style={{ color: T.textMuted }}>
                                                        {d.erpInvoiceNo
                                                            ? `${d.invoiceDate || ''} (${d.erpInvoiceNo})`
                                                            : d.wonDate || d.expectedCloseDate || 'Not set'}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {d.atRisk ? (
                                                            <div className="flex flex-wrap gap-1">
                                                                {(d.riskReasons || []).map((r) => (
                                                                    <span
                                                                        key={r}
                                                                        className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold"
                                                                    >
                                                                        {r}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <span className="text-emerald-500 font-bold text-[11px]">Healthy</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </main>

            <TargetManagerModal
                open={targetModalOpen}
                onClose={() => setTargetModalOpen(false)}
                calendarType={calendarType}
                fiscalYear={fiscalYear || meta.fiscalYear}
                fiscalYearLabel={meta.fiscalYearLabel || ''}
                pipelineId={pipelineId ? Number(pipelineId) : null}
                reps={meta.reps || []}
                targets={report?.targets || []}
                scope={meta.scope || 'COMPANY'}
                onSaved={() => {
                    setTargetModalOpen(false)
                    loadForecast()
                }}
            />
        </div>
    )
}

function KpiCard({ icon, color, label, value, sub, onClick }) {
    return (
        <div
            onClick={onClick}
            className={`rounded-2xl border p-4 transition-all ${onClick ? 'cursor-pointer hover:-translate-y-0.5' : ''}`}
            style={{ background: T.surface, borderColor: T.border }}
        >
            <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                    {label}
                </span>
                <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center"
                    style={{ background: `${color}18`, color }}
                >
                    <AppIcon name={icon} className="text-[16px]" />
                </div>
            </div>
            <div className="text-lg sm:text-xl font-black tracking-tight" style={{ color: T.textPrimary }}>
                {value}
            </div>
            <div className="text-[11px] mt-1 truncate font-medium" style={{ color: T.textMuted }}>
                {sub}
            </div>
        </div>
    )
}
