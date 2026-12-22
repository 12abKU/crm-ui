import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import platformBridgesAPI from '../../api/platformBridges'
import { T } from '../../constants/theme'
import Pagination from '../Pagination'
import AppIcon from '../ui/AppIcon'

function fmtTs(ts) {
    if (!ts) return 'Never'
    try {
        const d = new Date(ts)
        if (Number.isNaN(d.getTime())) return String(ts)
        return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    } catch {
        return String(ts)
    }
}

const FILTER_TABS = [
    ['ALL', 'All Bridges'],
    ['ISSUES', 'Errors / Offline'],
    ['ERRORS', 'With Errors'],
    ['OUTDATED', 'Outdated Version'],
    ['FAILED_JOBS', 'Failed / DLQ Vouchers'],
    ['ONLINE', 'Online Live'],
]

const PROVIDER_TABS = [
    ['ALL', 'All ERPs'],
    ['TALLY_PRIME', 'TallyPrime'],
    ['BUSY_ERP', 'BUSY ERP 21'],
]

export default function PlatformBridgeFleetPanel({ onSummaryChange }) {
    const [loading, setLoading] = useState(true)
    const [summary, setSummary] = useState({})
    const [bridges, setBridges] = useState([])
    const [page, setPage] = useState(0)
    const [pageSize, setPageSize] = useState(25)
    const [totalPages, setTotalPages] = useState(0)
    const [totalElements, setTotalElements] = useState(0)
    const [filter, setFilter] = useState('ALL')
    const [provider, setProvider] = useState('ALL')
    const [searchInput, setSearchInput] = useState('')
    const [searchQ, setSearchQ] = useState('')
    const [selected, setSelected] = useState(null) // { provider, companyId, bridge, jobs }
    const [diagLoading, setDiagLoading] = useState(false)
    const [busyKey, setBusyKey] = useState(null)

    useEffect(() => {
        const t = setTimeout(() => {
            const nextQ = searchInput.trim()
            if (nextQ !== searchQ) setLoading(true)
            setPage(0)
            setSearchQ(nextQ)
        }, 280)
        return () => clearTimeout(t)
    }, [searchInput, searchQ])

    const applyFleetResponse = useCallback((res) => {
        const nextSummary = res?.summary || {}
        setSummary(nextSummary)
        setBridges(Array.isArray(res?.bridges) ? res.bridges : [])
        setTotalPages(Number.isFinite(res?.totalPages) ? res.totalPages : 0)
        setTotalElements(Number.isFinite(res?.totalElements) ? res.totalElements : 0)
        if (onSummaryChange) onSummaryChange(nextSummary)
    }, [onSummaryChange])

    const loadFleet = useCallback(async (targetPage = page) => {
        setLoading(true)
        try {
            const res = await platformBridgesAPI.getFleet({
                page: targetPage,
                size: pageSize,
                filter,
                provider,
                q: searchQ || undefined,
            })
            applyFleetResponse(res)
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to load ERP bridge fleet')
        } finally {
            setLoading(false)
        }
    }, [page, pageSize, filter, provider, searchQ, applyFleetResponse])

    useEffect(() => {
        let active = true
        platformBridgesAPI.getFleet({
            page,
            size: pageSize,
            filter,
            provider,
            q: searchQ || undefined,
        })
            .then(res => {
                if (active) applyFleetResponse(res)
            })
            .catch(err => {
                if (active) toast.error(err?.userMessage || 'Failed to load ERP bridge fleet')
            })
            .finally(() => {
                if (active) setLoading(false)
            })
        return () => { active = false }
    }, [page, pageSize, filter, provider, searchQ, applyFleetResponse])

    const openDiagnostics = async (b) => {
        setDiagLoading(true)
        setSelected({ provider: b.provider, companyId: b.companyId, bridge: b, jobs: [] })
        try {
            const res = await platformBridgesAPI.getDiagnostics(b.provider, b.companyId)
            setSelected({
                provider: b.provider,
                companyId: b.companyId,
                bridge: res?.bridge || b,
                jobs: Array.isArray(res?.jobs) ? res.jobs : [],
            })
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to fetch bridge diagnostics')
        } finally {
            setDiagLoading(false)
        }
    }

    const runCommand = async (targetProvider, companyId, command, label) => {
        const key = `${targetProvider}-${companyId}-${command}`
        setBusyKey(key)
        try {
            await platformBridgesAPI.sendCommand(targetProvider, companyId, command)
            toast.success(`${label} queued for Company #${companyId}`)
            await loadFleet()
            if (selected && selected.companyId === companyId && selected.provider === targetProvider) {
                setTimeout(() => openDiagnostics({ provider: targetProvider, companyId }), command === 'FETCH_LOGS' ? 1800 : 800)
            }
        } catch (err) {
            toast.error(err?.userMessage || `Failed to queue ${label}`)
        } finally {
            setBusyKey(null)
        }
    }

    const runOtaAll = async () => {
        setBusyKey('OTA-ALL')
        try {
            const res = await platformBridgesAPI.triggerOtaAll(provider)
            toast.success(`Queued OTA v${res?.latestAgentVersion || ''} for ${res?.queuedBridges ?? 0} outdated bridge(s)`)
            await loadFleet()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to queue fleet OTA update')
        } finally {
            setBusyKey(null)
        }
    }

    const retryFailed = async (targetProvider, companyId) => {
        const key = `${targetProvider}-${companyId}-RETRY`
        setBusyKey(key)
        try {
            const res = await platformBridgesAPI.retryFailed(targetProvider, companyId)
            toast.success(`Re-queued ${res?.requeuedJobs ?? 0} failed/DLQ job(s)`)
            await loadFleet()
            await openDiagnostics({ provider: targetProvider, companyId })
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to retry DLQ jobs')
        } finally {
            setBusyKey(null)
        }
    }

    const selectFilter = (nextFilter) => {
        setLoading(true)
        setPage(0)
        setFilter(nextFilter)
    }

    const selectProvider = (nextProvider) => {
        setLoading(true)
        setPage(0)
        setProvider(nextProvider)
    }

    const changePageSize = (nextSize) => {
        setLoading(true)
        setPage(0)
        setPageSize(nextSize)
    }

    const changePage = (nextPage) => {
        setLoading(true)
        setPage(nextPage)
    }

    const kpiCards = [
        { k: 'ALL', label: 'Total Bridges', val: summary.totalBridges ?? 0, color: T.textPrimary },
        { k: 'ONLINE', label: 'Online Live', val: summary.onlineCount ?? 0, color: '#10B981' },
        { k: 'ISSUES', label: 'Offline / Stale', val: summary.offlineCount ?? 0, color: (summary.offlineCount || 0) > 0 ? '#D97706' : T.textPrimary },
        { k: 'ERRORS', label: 'With Errors', val: summary.errorCount ?? 0, color: (summary.errorCount || 0) > 0 ? T.error : T.textPrimary },
        { k: 'FAILED_JOBS', label: 'Failed / DLQ Jobs', val: summary.failedJobsTotal ?? 0, color: (summary.failedJobsTotal || 0) > 0 ? T.error : T.textPrimary },
    ]

    return (
        <>
            <section className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                {/* Toolbar Header */}
                <div className="p-5 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-4" style={{ borderColor: T.borderSubtle }}>
                    <div>
                        <div className="flex items-center gap-2">
                            <AppIcon name="hub" className="text-[20px]" style={{ color: T.primary }} />
                            <h3 className="text-base font-black" style={{ color: T.textPrimary }}>
                                Cross-Tenant Bridge Registry
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: T.primaryDim, color: T.primary }}>
                                Latest v{summary.latestAgentVersion || '2.1.0-java'}
                            </span>
                        </div>
                        <p className="text-xs mt-1" style={{ color: T.textMuted }}>
                            Sorted with failing, DLQ, offline, and outdated bridges first across every company. Paginated server-side ({pageSize}/page).
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={runOtaAll}
                            disabled={Boolean(busyKey) || (summary.outdatedCount || 0) === 0}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            style={{ background: (summary.outdatedCount || 0) > 0 ? '#d97706' : T.primary }}
                        >
                            <AppIcon name="system_update" className="text-[15px]" />
                            {provider !== 'ALL' ? `OTA ${provider === 'BUSY_ERP' ? 'BUSY' : 'Tally'} Outdated` : `OTA Update Outdated (${summary.outdatedCount ?? 0})`}
                        </button>
                        <button
                            type="button"
                            onClick={() => loadFleet(page)}
                            disabled={loading}
                            className="px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                            style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                        >
                            <AppIcon name="refresh" className={`text-[15px] ${loading ? 'animate-spin' : ''}`} />
                            Refresh
                        </button>
                    </div>
                </div>

                {/* Clickable Fleet KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-4 border-b" style={{ borderColor: T.borderSubtle, background: T.bg }}>
                    {kpiCards.map(card => {
                        const active = filter === card.k
                        return (
                            <button
                                key={card.k}
                                type="button"
                                onClick={() => selectFilter(card.k)}
                                className="p-3 rounded-xl border text-left cursor-pointer transition"
                                style={{
                                    background: T.surface,
                                    borderColor: active ? T.primary : T.borderSubtle,
                                    boxShadow: active ? `0 0 0 1px ${T.primary}` : 'none',
                                }}
                            >
                                <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>{card.label}</p>
                                <p className="text-lg font-black mt-0.5" style={{ color: card.color }}>{card.val}</p>
                            </button>
                        )
                    })}
                </div>

                {/* Status Filter, Provider Filter, Search & Page Size */}
                <div className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b" style={{ borderColor: T.borderSubtle }}>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {FILTER_TABS.map(([k, lbl]) => (
                            <button
                                key={k}
                                type="button"
                                onClick={() => selectFilter(k)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition"
                                style={{
                                    background: filter === k ? T.primary : T.surfaceHigh,
                                    color: filter === k ? '#fff' : T.textSecondary,
                                    borderColor: filter === k ? T.primary : T.borderSubtle,
                                }}
                            >
                                {lbl}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center rounded-lg p-0.5 border" style={{ background: T.bg, borderColor: T.borderSubtle }}>
                            {PROVIDER_TABS.map(([k, lbl]) => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => selectProvider(k)}
                                    className="px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition"
                                    style={{
                                        background: provider === k ? T.primary : 'transparent',
                                        color: provider === k ? '#fff' : T.textSecondary,
                                    }}
                                >
                                    {lbl}
                                </button>
                            ))}
                        </div>

                        <div className="relative flex-1 sm:w-64">
                            <AppIcon name="search" className="text-[14px] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: T.textMuted }} />
                            <input
                                type="search"
                                value={searchInput}
                                onChange={e => setSearchInput(e.target.value)}
                                placeholder="Search #ID, company, ERP, error..."
                                className="pl-8 pr-3 py-1.5 rounded-xl border text-xs outline-none w-full"
                                style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
                            />
                        </div>

                        <select
                            value={pageSize}
                            onChange={e => changePageSize(Number(e.target.value))}
                            aria-label="Rows per page"
                            className="px-2.5 py-1.5 rounded-xl border text-xs font-semibold outline-none cursor-pointer"
                            style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
                        >
                            <option value={25}>25 / page</option>
                            <option value={50}>50 / page</option>
                            <option value={100}>100 / page</option>
                        </select>
                    </div>
                </div>

                {/* Paginated Fleet Table */}
                {bridges.length === 0 ? (
                    <div className="p-10 text-center text-xs" style={{ color: T.textMuted }}>
                        {loading ? 'Loading ERP bridges across companies...' : 'No ERP bridges match the current filter.'}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b text-[10px] uppercase tracking-wider" style={{ borderColor: T.borderSubtle, color: T.textMuted }}>
                                    <th className="py-2.5 px-4 font-bold">Company &amp; ERP</th>
                                    <th className="py-2.5 px-3 font-bold">Status</th>
                                    <th className="py-2.5 px-3 font-bold">Version</th>
                                    <th className="py-2.5 px-3 font-bold">Heartbeat / Queue</th>
                                    <th className="py-2.5 px-3 font-bold">Last Error / Failed Jobs</th>
                                    <th className="py-2.5 px-4 font-bold text-right">Remote Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bridges.map(b => (
                                    <tr key={`${b.provider}-${b.companyId}`} className="border-b last:border-b-0" style={{ borderColor: T.borderSubtle }}>
                                        <td className="py-3 px-4">
                                            <p className="font-bold" style={{ color: T.textPrimary }}>
                                                #{b.companyId} {b.companyName}
                                            </p>
                                            <p className="text-[11px]" style={{ color: T.textMuted }}>
                                                {b.providerLabel} · {b.openCompanyName || b.configuredErpCompany || 'Unconfigured'}
                                            </p>
                                        </td>
                                        <td className="py-3 px-3">
                                            <span
                                                className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase"
                                                style={{
                                                    background: b.online ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)',
                                                    color: b.online ? '#10B981' : '#D97706',
                                                }}
                                            >
                                                {b.online ? 'Online' : 'Offline'}
                                            </span>
                                        </td>
                                        <td className="py-3 px-3 font-mono">
                                            <span style={{ color: T.textPrimary }}>v{b.agentVersion || '—'}</span>
                                            {b.outdated && (
                                                <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold" style={{ background: 'rgba(245,158,11,0.16)', color: '#d97706' }}>
                                                    Outdated
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-3">
                                            <p style={{ color: T.textSecondary }}>{fmtTs(b.lastHeartbeatAt)}</p>
                                            <p className="text-[10px]" style={{ color: T.textMuted }}>
                                                Local Q: {b.localPendingCount ?? 0} · CRM Q: {b.queuedJobs ?? 0}
                                            </p>
                                        </td>
                                        <td className="py-3 px-3 max-w-xs">
                                            {b.lastError ? (
                                                <p className="text-[11px] font-mono truncate" style={{ color: T.error }} title={b.lastError}>
                                                    {b.lastError}
                                                </p>
                                            ) : (
                                                <span className="text-[11px]" style={{ color: T.textMuted }}>No bridge error</span>
                                            )}
                                            {b.failedJobs > 0 && (
                                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ background: T.errorDim, color: T.error }}>
                                                    {b.failedJobs} Failed / DLQ job(s)
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => openDiagnostics(b)}
                                                    className="px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer"
                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.primary }}
                                                >
                                                    Logs &amp; Queue
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => runCommand(b.provider, b.companyId, 'FETCH_LOGS', 'Fetch Logs')}
                                                    disabled={Boolean(busyKey)}
                                                    className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                                >
                                                    Fetch Logs
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => runCommand(b.provider, b.companyId, 'SELF_UPDATE', 'OTA Update')}
                                                    disabled={Boolean(busyKey)}
                                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                                    style={{
                                                        background: b.outdated ? '#d97706' : T.surfaceHigh,
                                                        color: b.outdated ? '#fff' : T.textPrimary,
                                                        border: b.outdated ? 'none' : `1px solid ${T.border}`,
                                                    }}
                                                >
                                                    OTA Update
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <Pagination
                    page={page}
                    totalPages={totalPages}
                    totalElements={totalElements}
                    pageSize={pageSize}
                    onPage={changePage}
                />
            </section>

            {/* Right Slide-Over Diagnostics Drawer (stays independent of table page/scroll) */}
            {selected && (
                <>
                    <div
                        onClick={() => setSelected(null)}
                        style={{
                            position: 'fixed',
                            inset: 0,
                            background: 'rgba(2, 6, 23, 0.5)',
                            backdropFilter: 'blur(2px)',
                            zIndex: 200,
                        }}
                    />
                    <aside
                        className="fixed top-0 right-0 bottom-0 w-full max-w-2xl z-[201] border-l flex flex-col overflow-hidden shadow-2xl"
                        style={{ background: T.surface, borderColor: T.border }}
                    >
                        <div className="p-5 border-b flex items-start justify-between gap-4" style={{ borderColor: T.borderSubtle, background: T.bg }}>
                            <div className="min-w-0">
                                <h4 className="text-base font-black truncate" style={{ color: T.textPrimary }}>
                                    #{selected.companyId} {selected.bridge?.companyName} — {selected.bridge?.providerLabel}
                                </h4>
                                <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                    Agent v{selected.bridge?.agentVersion || '—'} · Mode: {selected.bridge?.syncMode || 'LOCAL_AGENT'} · Last log upload: {fmtTs(selected.bridge?.lastLogUpdatedAt)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelected(null)}
                                aria-label="Close diagnostics"
                                className="p-1.5 rounded-lg border cursor-pointer shrink-0"
                                style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
                            >
                                <AppIcon name="close" className="text-[16px]" />
                            </button>
                        </div>

                        <div className="p-4 border-b flex flex-wrap gap-2" style={{ borderColor: T.borderSubtle }}>
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'FETCH_LOGS', 'Fetch Live Logs')}
                                disabled={Boolean(busyKey)}
                                className="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer"
                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                            >
                                Pull Live bridge.log
                            </button>
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'RESTART', 'Restart Bridge')}
                                disabled={Boolean(busyKey)}
                                className="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer"
                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textSecondary }}
                            >
                                Restart Bridge
                            </button>
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'SELF_UPDATE', 'OTA Update')}
                                disabled={Boolean(busyKey)}
                                className="px-3 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer"
                                style={{ background: '#d97706' }}
                            >
                                Push OTA Update
                            </button>
                            {(selected.jobs || []).some(j => j.status === 'FAILED' || j.isDlq) && (
                                <button
                                    type="button"
                                    onClick={() => retryFailed(selected.provider, selected.companyId)}
                                    disabled={Boolean(busyKey)}
                                    className="px-3 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer"
                                    style={{ background: '#059669' }}
                                >
                                    Retry Failed Jobs
                                </button>
                            )}
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 space-y-5">
                            <div className="rounded-xl border overflow-hidden" style={{ borderColor: T.border, background: '#0b1220' }}>
                                <div className="px-3 py-2 flex items-center justify-between border-b text-[10px] font-bold uppercase tracking-wider" style={{ borderColor: 'rgba(148,163,184,0.2)', color: '#94a3b8' }}>
                                    <span>Client PC bridge.log Tail</span>
                                    <button type="button" onClick={() => openDiagnostics(selected.bridge)} className="text-sky-400 hover:underline cursor-pointer">
                                        Refresh
                                    </button>
                                </div>
                                <pre className="p-3.5 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-72 whitespace-pre-wrap break-words" style={{ color: '#e2e8f0' }}>
                                    {diagLoading
                                        ? 'Loading diagnostics...'
                                        : (selected.bridge?.lastLogTail || 'No log uploaded yet. Click "Pull Live bridge.log" to fetch logs from this customer bridge.')}
                                </pre>
                            </div>

                            <div className="rounded-xl border p-4" style={{ background: T.bg, borderColor: T.borderSubtle }}>
                                <p className="text-xs font-black mb-3" style={{ color: T.textPrimary }}>
                                    Recent &amp; Failed Voucher Queue Jobs ({(selected.jobs || []).length})
                                </p>
                                {(selected.jobs || []).length === 0 ? (
                                    <p className="text-xs" style={{ color: T.textMuted }}>No voucher jobs recorded for this company.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-[11px]">
                                            <thead>
                                                <tr className="border-b" style={{ borderColor: T.borderSubtle, color: T.textMuted }}>
                                                    <th className="py-1.5 pr-3">Job</th>
                                                    <th className="py-1.5 pr-3">Deal / Type</th>
                                                    <th className="py-1.5 pr-3">Status</th>
                                                    <th className="py-1.5">Voucher / Error Message</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {selected.jobs.map(j => (
                                                    <tr key={j.id} className="border-b last:border-b-0" style={{ borderColor: T.borderSubtle }}>
                                                        <td className="py-2 pr-3 font-mono font-bold" style={{ color: T.textPrimary }}>#{j.id}</td>
                                                        <td className="py-2 pr-3" style={{ color: T.textSecondary }}>
                                                            {j.dealTitle || '—'} · <span className="font-semibold">{j.voucherType}</span>
                                                        </td>
                                                        <td className="py-2 pr-3">
                                                            <span
                                                                className="px-1.5 py-0.5 rounded font-bold text-[10px]"
                                                                style={{
                                                                    background: (j.status === 'FAILED' || j.isDlq) ? T.errorDim : (j.status === 'SYNCED' ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)'),
                                                                    color: (j.status === 'FAILED' || j.isDlq) ? T.error : (j.status === 'SYNCED' ? '#10B981' : '#D97706'),
                                                                }}
                                                            >
                                                                {j.status}{j.isDlq ? ' (DLQ)' : ''}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 font-mono" style={{ color: j.errorMessage ? T.error : T.textSecondary }}>
                                                            {j.errorMessage || j.voucherNumber || '—'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    </aside>
                </>
            )}
        </>
    )
}
