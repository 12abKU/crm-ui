import { useState } from 'react'
import toast from 'react-hot-toast'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { T } from '../../constants/theme'
import AppIcon from '../ui/AppIcon'

function formatHeartbeat(ts) {
    if (!ts) return 'Never'
    try {
        const d = new Date(ts)
        if (Number.isNaN(d.getTime())) return String(ts)
        return d.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
        })
    } catch {
        return String(ts)
    }
}

/**
 * Shared self-healing ERP Desktop Bridge telemetry & remote command bar
 * for TallySettings and BusySettings.
 */
export default function ErpBridgeTelemetryBar({ provider = 'TALLY_PRIME', config, onCommandSent }) {
    const [busyCmd, setBusyCmd] = useState(null)
    const [showLogs, setShowLogs] = useState(false)
    if (!config) return null

    const isBusy = provider === 'BUSY_ERP'
    const apiClient = isBusy ? busyAPI : tallyAPI
    const hasUpdate = Boolean(
        config.latestAgentVersion &&
        config.agentVersion &&
        config.latestAgentVersion !== config.agentVersion
    )

    const sendCommand = async (cmd, label) => {
        setBusyCmd(cmd)
        try {
            await apiClient.sendBridgeCommand(cmd)
            toast.success(`${label} command queued for desktop bridge`)
            if (cmd === 'FETCH_LOGS') setShowLogs(true)
            if (onCommandSent) onCommandSent(cmd)
        } catch (err) {
            toast.error(err?.userMessage || err?.response?.data?.message || `Failed to queue ${label}`)
        } finally {
            setBusyCmd(null)
        }
    }

    const pendingCount = Number(config.localPendingCount ?? 0)

    return (
        <div
            className="pt-3 mt-1 border-t flex flex-col gap-2.5"
            style={{ borderColor: T.borderSubtle }}
            data-testid={`erp-bridge-telemetry-${isBusy ? 'busy' : 'tally'}`}
        >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="px-2.5 py-2 rounded-lg border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Open ERP Company</p>
                    <p className="text-xs font-bold truncate mt-0.5" style={{ color: T.textPrimary }} title={config.openCompanyName || ''}>
                        {config.openCompanyName || ((config.isConnected || config.agentConnected) ? 'Detected (Unnamed)' : 'Bridge Offline')}
                    </p>
                </div>

                <div className="px-2.5 py-2 rounded-lg border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Bridge Version</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-xs font-bold font-mono" style={{ color: T.textPrimary }}>
                            v{config.agentVersion || '—'}
                        </span>
                        {hasUpdate && (
                            <span
                                className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase"
                                style={{ background: 'rgba(245,158,11,0.16)', color: '#d97706' }}
                            >
                                v{config.latestAgentVersion} ready
                            </span>
                        )}
                    </div>
                </div>

                <div className="px-2.5 py-2 rounded-lg border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Local Queue Buffer</p>
                    <p
                        className="text-xs font-bold mt-0.5"
                        style={{ color: pendingCount > 0 ? '#d97706' : '#10b981' }}
                    >
                        {pendingCount} {pendingCount === 1 ? 'pending job' : 'pending jobs'}
                    </p>
                </div>

                <div className="px-2.5 py-2 rounded-lg border" style={{ background: T.surface, borderColor: T.borderSubtle }}>
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Last Heartbeat</p>
                    <p className="text-xs font-semibold mt-0.5" style={{ color: T.textSecondary }}>
                        {formatHeartbeat(config.lastHeartbeatAt || config.agentLastHeartbeat)}
                    </p>
                </div>
            </div>

            {config.lastError && (
                <div
                    className="px-3 py-2 rounded-lg border text-[11px] flex items-start gap-2"
                    style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}
                >
                    <AppIcon name="warning" className="text-[15px] shrink-0 mt-0.5" />
                    <span className="font-mono break-all">Last Bridge Error: {config.lastError}</span>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px]" style={{ color: T.textMuted }}>
                    <span>Remote Bridge Controls</span>
                    {config.pendingCommand && (
                        <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1"
                            style={{ background: T.primaryDim, color: T.primary }}
                        >
                            <AppIcon name="schedule" className="text-[12px]" />
                            Queued: {config.pendingCommand}
                        </span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => sendCommand('SYNC_MASTERS', 'Re-Sync Masters')}
                        disabled={Boolean(busyCmd)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 transition"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <AppIcon name="sync" className={`text-[13px] ${busyCmd === 'SYNC_MASTERS' ? 'animate-spin' : ''}`} />
                        Re-Sync Masters
                    </button>

                    <button
                        type="button"
                        onClick={() => sendCommand('SYNC_INVOICES', 'Sync Invoices')}
                        disabled={Boolean(busyCmd)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 transition"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <AppIcon name="receipt_long" className="text-[13px]" />
                        Sync Invoices
                    </button>

                    <button
                        type="button"
                        onClick={() => sendCommand('RESTART', 'Restart Bridge')}
                        disabled={Boolean(busyCmd)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 transition"
                        style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                    >
                        <AppIcon name="restart_alt" className="text-[13px]" />
                        Restart Bridge
                    </button>

                    <button
                        type="button"
                        onClick={() => sendCommand('FETCH_LOGS', 'Fetch Bridge Logs')}
                        disabled={Boolean(busyCmd)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 transition"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                    >
                        <AppIcon name="description" className="text-[13px]" />
                        Fetch Logs
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowLogs(v => !v)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition"
                        style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                    >
                        <AppIcon name={showLogs ? 'expand_less' : 'expand_more'} className="text-[13px]" />
                        {showLogs ? 'Hide Logs' : 'View Logs'}
                    </button>

                    <button
                        type="button"
                        onClick={() => sendCommand('SELF_UPDATE', 'OTA Self-Update')}
                        disabled={Boolean(busyCmd)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 transition"
                        style={{
                            background: hasUpdate ? '#d97706' : T.surface,
                            border: hasUpdate ? 'none' : `1px solid ${T.border}`,
                            color: hasUpdate ? '#ffffff' : T.primary,
                        }}
                    >
                        <AppIcon name="system_update" className="text-[13px]" />
                        {hasUpdate ? `Update to v${config.latestAgentVersion}` : 'OTA Update'}
                    </button>
                </div>
            </div>

            {showLogs && (
                <div className="mt-1 rounded-xl border overflow-hidden" style={{ borderColor: T.border, background: '#0b1220' }}>
                    <div className="px-3 py-1.5 flex items-center justify-between border-b text-[10px] font-bold uppercase tracking-wider" style={{ borderColor: 'rgba(148,163,184,0.2)', color: '#94a3b8' }}>
                        <span>Desktop bridge.log tail {config.lastLogUpdatedAt ? `(Updated ${formatHeartbeat(config.lastLogUpdatedAt)})` : ''}</span>
                        {onCommandSent && (
                            <button
                                type="button"
                                onClick={() => onCommandSent('REFRESH')}
                                className="text-[10px] font-bold text-sky-400 hover:underline cursor-pointer"
                            >
                                Refresh View
                            </button>
                        )}
                    </div>
                    <pre className="p-3 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-56 whitespace-pre-wrap break-words" style={{ color: '#e2e8f0' }}>
                        {config.lastLogTail || 'No desktop log uploaded yet. Click "Fetch Logs" (bridge uploads its latest bridge.log automatically on errors or when requested).'}
                    </pre>
                </div>
            )}
        </div>
    )
}
