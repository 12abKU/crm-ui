import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import platformBridgesAPI from '../../api/platformBridges'
import { T } from '../../constants/theme'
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

export default function PlatformBridgeFleetPanel() {
    const [loading, setLoading] = useState(true)
    const [summary, setSummary] = useState({})
    const [bridges, setBridges] = useState([])
    const [filter, setFilter] = useState('ALL')
    const [searchQ, setSearchQ] = useState('')
    const [selected, setSelected] = useState(null) // { provider, companyId, bridge, jobs }
    const [diagLoading, setDiagLoading] = useState(false)
    const [busyKey, setBusyKey] = useState(null)

    const loadFleet = useCallback(async (withSpinner = true) => {
        if (withSpinner) setLoading(true)
        try {
            const res = await platformBridgesAPI.getFleet()
            setSummary(res?.summary || {})
            setBridges(Array.isArray(res?.bridges) ? res.bridges : [])
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to load ERP bridge fleet')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        let active = true
        platformBridgesAPI.getFleet()
            .then(res => {
                if (!active) return
                setSummary(res?.summary || {})
                setBridges(Array.isArray(res?.bridges) ? res.bridges : [])
            })
            .catch(err => {
                if (active) toast.error(err?.userMessage || 'Failed to load ERP bridge fleet')
            })
            .finally(() => {
                if (active) setLoading(false)
            })
        return () => { active = false }
    }, [])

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

    const runCommand = async (provider, companyId, command, label) => {
        const key = `${provider}-${companyId}-${command}`
        setBusyKey(key)
        try {
            await platformBridgesAPI.sendCommand(provider, companyId, command)
            toast.success(`${label} queued for Company #${companyId}`)
            await loadFleet()
            if (selected && selected.companyId === companyId && selected.provider === provider) {
                setTimeout(() => openDiagnostics({ provider, companyId }), command === 'FETCH_LOGS' ? 1800 : 800)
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
            const res = await platformBridgesAPI.triggerOtaAll()
            toast.success(`Queued OTA v${res?.latestAgentVersion || ''} for ${res?.queuedBridges ?? 0} outdated bridge(s)`)
            loadFleet()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to queue fleet OTA update')
        } finally {
            setBusyKey(null)
        }
    }

    const retryFailed = async (provider, companyId) => {
        const key = `${provider}-${companyId}-RETRY`
        setBusyKey(key)
        try {
            const res = await platformBridgesAPI.retryFailed(provider, companyId)
            toast.success(`Re-queued ${res?.requeuedJobs ?? 0} failed/DLQ job(s)`)
            await loadFleet()
            await openDiagnostics({ provider, companyId })
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to retry DLQ jobs')
        } finally {
            setBusyKey(null)
        }
    }

    const filtered = useMemo(() => {
        const q = searchQ.trim().toLowerCase()
        return bridges.filter(b => {
            if (filter === 'ISSUES' && !b.hasIssue) return false
            if (filter === 'OUTDATED' && !b.outdated) return false
            if (filter === 'FAILED_JOBS' && !(b.failedJobs > 0)) return false
            if (!q) return true
            return [b.companyName, b.openCompanyName, b.configuredErpCompany, b.providerLabel, b.lastError, String(b.companyId)]
                .filter(Boolean)
                .some(v => String(v).toLowerCase().includes(q))
        })
    }, [bridges, filter, searchQ])

    return (
        <section className="mb-8 rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
            <div className="p-5 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-4" style={{ borderColor: T.borderSubtle }}>
                <div>
                    <div className="flex items-center gap-2">
                        <AppIcon name="hub" className="text-[20px]" style={{ color: T.primary }} />
                        <h3 className="text-base font-black" style={{ color: T.textPrimary }}>
                            ERP Desktop Bridge Fleet &amp; Remote Logs
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: T.primaryDim, color: T.primary }}>
                            Latest v{summary.latestAgentVersion || '2.1.0-java'}
                        </span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: T.textMuted }}>
                        Monitor every customer&apos;s TallyPrime &amp; BUSY desktop bridge, fetch live bridge.log tails, retry failed voucher jobs, and push OTA updates.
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
                        OTA Update Outdated ({summary.outdatedCount ?? 0})
                    </button>
                    <button
                        type="button"
                        onClick={loadFleet}
                        disabled={loading}
                        className="px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                    >
                        <AppIcon name="refresh" className={`text-[15px] ${loading ? 'animate-spin' : ''}`} />
                        Refresh Fleet
                    </button>
                </div>
            </div>

            {/* Fleet KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-4 border-b" style={{ borderColor: T.borderSubtle, background: T.bg }}>
                <div className="p-3 rounded-xl border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Total Bridges</p>
                    <p className="text-lg font-black mt-0.5" style={{ color: T.textPrimary }}>{summary.totalBridges ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Online Live</p>
                    <p className="text-lg font-black mt-0.5 text-emerald-500">{summary.onlineCount ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Offline / Stale</p>
                    <p className="text-lg font-black mt-0.5" style={{ color: (summary.offlineCount || 0) > 0 ? '#d97706' : T.textPrimary }}>{summary.offlineCount ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>With Errors</p>
                    <p className="text-lg font-black mt-0.5" style={{ color: (summary.errorCount || 0) > 0 ? T.error : T.textPrimary }}>{summary.errorCount ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Failed / DLQ Jobs</p>
                    <p className="text-lg font-black mt-0.5" style={{ color: (summary.failedJobsTotal || 0) > 0 ? T.error : T.textPrimary }}>{summary.failedJobsTotal ?? 0}</p>
                </div>
            </div>

            {/* Filter & Search */}
            <div className="p-4 flex flex-wrap items-center justify-between gap-2.5 border-b" style={{ borderColor: T.borderSubtle }}>
                <div className="flex flex-wrap gap-1.5">
                    {[
                        ['ALL', 'All Bridges'],
                        ['ISSUES', 'Errors / Offline'],
                        ['OUTDATED', 'Outdated Version'],
                        ['FAILED_JOBS', 'Failed / DLQ Vouchers'],
                    ].map(([k, lbl]) => (
                        <button
                            key={k}
                            type="button"
                            onClick={() => setFilter(k)}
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
                <input
                    type="search"
                    value={searchQ}
                    onChange={e => setSearchQ(e.target.value)}
                    placeholder="Filter company, ERP name, or error..."
                    className="px-3 py-1.5 rounded-xl border text-xs outline-none w-full sm:w-72"
                    style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
                />
            </div>

            {/* Table */}
            {filtered.length === 0 ? (
                <div className="p-8 text-center text-xs" style={{ color: T.textMuted }}>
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
                            {filtered.map(b => (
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

            {/* Diagnostics Drawer / Expanded Inspector */}
            {selected && (
                <div className="p-5 border-t space-y-4" style={{ borderColor: T.border, background: T.bg }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h4 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                #{selected.companyId} {selected.bridge?.companyName} — {selected.bridge?.providerLabel} Diagnostics
                            </h4>
                            <p className="text-[11px]" style={{ color: T.textMuted }}>
                                Version v{selected.bridge?.agentVersion || '—'} · Last log upload: {fmtTs(selected.bridge?.lastLogUpdatedAt)}
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'FETCH_LOGS', 'Fetch Live Logs')}
                                disabled={Boolean(busyKey)}
                                className="px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            >
                                Pull Live bridge.log
                            </button>
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'RESTART', 'Restart Bridge')}
                                disabled={Boolean(busyKey)}
                                className="px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer"
                                style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                            >
                                Restart Bridge
                            </button>
                            <button
                                type="button"
                                onClick={() => runCommand(selected.provider, selected.companyId, 'SELF_UPDATE', 'OTA Update')}
                                disabled={Boolean(busyKey)}
                                className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold cursor-pointer"
                                style={{ background: '#d97706' }}
                            >
                                Push OTA Update
                            </button>
                            {(selected.jobs || []).some(j => j.status === 'FAILED' || j.isDlq) && (
                                <button
                                    type="button"
                                    onClick={() => retryFailed(selected.provider, selected.companyId)}
                                    disabled={Boolean(busyKey)}
                                    className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold cursor-pointer"
                                    style={{ background: '#059669' }}
                                >
                                    Retry Failed Jobs
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setSelected(null)}
                                className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
                            >
                                Close
                            </button>
                        </div>
                    </div>

                    <div className="rounded-xl border overflow-hidden" style={{ borderColor: T.border, background: '#0b1220' }}>
                        <div className="px-3 py-1.5 flex items-center justify-between border-b text-[10px] font-bold uppercase tracking-wider" style={{ borderColor: 'rgba(148,163,184,0.2)', color: '#94a3b8' }}>
                            <span>Client PC bridge.log Tail</span>
                            <button type="button" onClick={() => openDiagnostics(selected.bridge)} className="text-sky-400 hover:underline cursor-pointer">
                                Refresh
                            </button>
                        </div>
                        <pre className="p-3 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-words" style={{ color: '#e2e8f0' }}>
                            {diagLoading
                                ? 'Loading diagnostics...'
                                : (selected.bridge?.lastLogTail || 'No log uploaded yet. Click "Pull Live bridge.log" to fetch logs from this customer bridge.')}
                        </pre>
                    </div>

                    <div className="rounded-xl border p-3" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                        <p className="text-xs font-black mb-2" style={{ color: T.textPrimary }}>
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
                                                <td className="py-1.5 pr-3 font-mono font-bold" style={{ color: T.textPrimary }}>#{j.id}</td>
                                                <td className="py-1.5 pr-3" style={{ color: T.textSecondary }}>
                                                    {j.dealTitle || '—'} · <span className="font-semibold">{j.voucherType}</span>
                                                </td>
                                                <td className="py-1.5 pr-3">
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
                                                <td className="py-1.5 font-mono" style={{ color: j.errorMessage ? T.error : T.textSecondary }}>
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
            )}
        </section>
    )
}
