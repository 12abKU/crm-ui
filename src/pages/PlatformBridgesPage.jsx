import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import TopBar from '../components/TopBar'
import PlatformBridgeFleetPanel from '../components/platform/PlatformBridgeFleetPanel'
import AppIcon from '../components/ui/AppIcon'
import { T } from '../constants/theme'

const DOT_GRID = `url("data:image/svg+xml,%3Csvg width='28' height='28' viewBox='0 0 28 28' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='1' cy='1' r='1' fill='rgba(255,255,255,0.07)'/%3E%3C/svg%3E")`

export default function PlatformBridgesPage() {
    const navigate = useNavigate()
    const [fleetSummary, setFleetSummary] = useState(null)

    return (
        <div style={{ background: T.bg, minHeight: '100vh' }}>
            <TopBar />

            <div
                style={{
                    background: `linear-gradient(140deg, ${T.heroBgFrom} 0%, ${T.heroBgMid} 60%, ${T.heroBgTo} 100%)`,
                    backgroundImage: `${DOT_GRID}, linear-gradient(140deg, ${T.heroBgFrom} 0%, ${T.heroBgMid} 60%, ${T.heroBgTo} 100%)`,
                    position: 'relative',
                    overflow: 'hidden',
                }}
            >
                <div style={{ position: 'absolute', top: -70, right: -70, width: 300, height: 300, borderRadius: '50%', background: T.heroAccentGlow, filter: 'blur(75px)', pointerEvents: 'none' }} />
                <div className="px-4 py-8 md:px-9 md:py-9 relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div
                            className="w-13 h-13 rounded-2xl flex items-center justify-center shrink-0"
                            style={{ background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.18)' }}
                        >
                            <AppIcon name="hub" className="text-[26px]" style={{ color: T.heroSubText }} />
                        </div>
                        <div>
                            <div
                                className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 mb-2"
                                style={{ background: T.heroBadgeBg, border: `1px solid ${T.heroBadgeBorder}` }}
                            >
                                <AppIcon name="shield_person" className="text-[11px]" style={{ color: T.heroBadgeText }} />
                                <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: T.heroBadgeText }}>
                                    Platform Fleet Monitor {fleetSummary ? `· ${fleetSummary.totalBridges ?? 0} Bridges` : ''}
                                </span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-black text-white m-0 tracking-tight">
                                ERP Bridge Fleet &amp; Remote Logs
                            </h1>
                            <p className="text-xs sm:text-sm mt-1.5 font-medium" style={{ color: 'rgba(255,255,255,0.60)' }}>
                                Server-paginated monitor for TallyPrime &amp; BUSY bridges across all companies, remote bridge.log inspection, DLQ retry, and OTA updates.
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/platform')}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0 self-start md:self-auto"
                        style={{
                            background: 'rgba(255,255,255,0.10)',
                            color: '#fff',
                            border: '1px solid rgba(255,255,255,0.20)',
                        }}
                    >
                        <AppIcon name="arrow_back" className="text-[15px]" />
                        Back to Companies
                    </button>
                </div>
            </div>

            <main className="px-4 py-8 md:px-9 md:py-10">
                <PlatformBridgeFleetPanel onSummaryChange={setFleetSummary} />
            </main>
        </div>
    )
}
