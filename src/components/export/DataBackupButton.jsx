import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { useFloating, autoUpdate, offset, flip, shift, FloatingPortal } from '@floating-ui/react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import { extractApiErrorMessage } from '../../api'
import { downloadAuthenticatedBlob } from '../../utils/csvExport'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import DataExportCenter from './DataExportCenter'

export default function DataBackupButton() {
    const [open, setOpen] = useState(false)
    const [modalOpen, setModalOpen] = useState(false)
    const [zipDownloading, setZipDownloading] = useState(false)
    const ref = useRef(null)

    const role = useSelector(s => s.auth.role)
    const entitlements = useSelector(s => s.auth.entitlements)
    const isAdminOrAbove = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN' || role === 'SUPER_ADMIN'

    const { refs, floatingStyles } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: 'bottom-start',
        strategy: 'fixed',
        whileElementsMounted: autoUpdate,
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
    })

    useEffect(() => {
        const handler = (e) => {
            const wrapper = ref.current
            const floating = refs.floating.current
            if (wrapper && !wrapper.contains(e.target) && (!floating || !floating.contains(e.target))) {
                setOpen(false)
            }
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [refs.floating])

    if (!isAdminOrAbove) return null

    const guardFeature = () => {
        if (role !== 'SUPER_ADMIN' && !isFeatureEnabled(entitlements, 'pdfReports')) {
            setOpen(false)
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'Full Data Backup & Export')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return false
        }
        return true
    }

    const handleFullZipExport = async () => {
        if (!guardFeature()) return
        setOpen(false)
        setZipDownloading(true)
        try {
            await downloadAuthenticatedBlob('/api/export/bundle', {}, 'crm-company-data-backup.zip', 'application/zip')
            toast.success('Full company CRM backup ZIP exported')
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || 'Failed to export company backup ZIP')
        } finally {
            setZipDownloading(false)
        }
    }

    return (
        <div className="relative" ref={ref}>
            <button
                ref={refs.setReference}
                type="button"
                onClick={() => setOpen(o => !o)}
                disabled={zipDownloading}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                style={{
                    background: 'rgba(255, 255, 255, 0.14)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.28)',
                    backdropFilter: 'blur(8px)',
                }}
                title="Backup & export all CRM data (Leads, Contacts, Accounts, Deals, Chats, Audit)"
            >
                <span className="material-symbols-outlined text-[16px]">
                    {zipDownloading ? 'hourglass_empty' : 'cloud_download'}
                </span>
                <span>{zipDownloading ? 'Backing up...' : 'Data Backup'}</span>
                <span
                    className="material-symbols-outlined text-[14px]"
                    style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
                >
                    expand_more
                </span>
            </button>

            {open && (
                <FloatingPortal>
                    <div
                        ref={refs.setFloating}
                        className="rounded-xl overflow-hidden"
                        style={{
                            background: T.surface || '#fff',
                            border: `1px solid ${T.border || 'rgba(195,198,215,0.5)'}`,
                            boxShadow: '0 12px 36px rgba(0,0,0,0.35), 0 2px 8px rgba(0,0,0,0.15)',
                            minWidth: '250px',
                            zIndex: 99999,
                            ...floatingStyles,
                        }}
                    >
                        <p className="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: T.primary }}>
                            Company Data Backup
                        </p>

                        <button
                            type="button"
                            onClick={handleFullZipExport}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: T.primary }}>archive</span>
                            <span>Full Backup (.zip)</span>
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted }}>All 24 Modules</span>
                        </button>

                        <div style={{ height: '1px', background: T.borderSubtle || '#eff4ff', margin: '0 12px' }} />

                        <button
                            type="button"
                            onClick={() => {
                                if (!guardFeature()) return
                                setOpen(false)
                                setModalOpen(true)
                            }}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: '#0284c7' }}>dataset</span>
                            <span>Leads, Contacts, Deals CSVs</span>
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted }}>Select</span>
                        </button>

                        <div className="pb-1" />
                    </div>
                </FloatingPortal>
            )}

            {modalOpen && (
                <FloatingPortal>
                    <div
                        className="fixed inset-0 z-[115] flex items-center justify-center p-4"
                        style={{ background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)' }}
                        onClick={() => setModalOpen(false)}
                    >
                        <div
                            className="w-full max-w-5xl max-h-[88vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
                            style={{ background: T.surfaceRaised || '#f8fafc', borderColor: T.border }}
                            onClick={e => e.stopPropagation()}
                        >
                            <div
                                className="px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0"
                                style={{ background: T.surface, borderColor: T.border }}
                            >
                                <div className="flex items-center gap-2">
                                    <span className="material-symbols-outlined text-[20px]" style={{ color: T.primary }}>cloud_download</span>
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Company Data Backup &amp; Export Center</h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                                    style={{ color: T.textMuted }}
                                >
                                    <span className="material-symbols-outlined text-[20px]">close</span>
                                </button>
                            </div>
                            <div className="p-5 overflow-y-auto flex-1">
                                <DataExportCenter compact />
                            </div>
                        </div>
                    </div>
                </FloatingPortal>
            )}
        </div>
    )
}
