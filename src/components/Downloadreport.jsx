import { useState, useRef, useEffect } from 'react'
import { useSelector } from 'react-redux'
import { downloadPdfAsync, openPdfAsync, savePdfBlob } from '../utils/downloadPdfAsync'
import { downloadExcelReport } from '../utils/downloadExcelAsync'
import { T } from '../constants/theme'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../utils/licensing'
import { useFloating, autoUpdate, offset, flip, shift, FloatingPortal } from '@floating-ui/react'
import { toast } from 'react-hot-toast'
import { downloadAuthenticatedBlob } from '../utils/csvExport'
import { extractApiErrorMessage } from '../api'
import DataExportCenter from './export/DataExportCenter'

// ─── CSV ─────────────────────────────────────────────────────────────────────
function downloadCSV(stats, name) {
    const date = new Date().toLocaleDateString('en-IN')

    const rows = [
        ['CRM EXECUTIVE DASHBOARD REPORT'],
        ['Generated For:', name || 'User', 'Generated Date:', date, 'Report Type:', 'Consolidated CRM Overview'],
        [],
        ['EXECUTIVE METRICS (KPIs)'],
        [
            'Active Deals',
            'Total Revenue (INR)',
            'Total Accounts',
            'Total Contacts',
            'New Contacts (This Month)',
            'New Deals (This Month)',
            'Won Deals',
            'Lost Deals',
            'Win Rate (%)'
        ],
        [
            stats?.activeDeals ?? 0,
            stats?.totalRevenue ?? 0,
            stats?.totalAccounts ?? 0,
            stats?.totalContacts ?? 0,
            stats?.newContactsThisMonth ?? 0,
            stats?.newDealsThisMonth ?? 0,
            stats?.wonCount ?? 0,
            stats?.lostCount ?? 0,
            `${stats?.winRate ?? 0}%`
        ],
        [],
        ...(stats?.openDealsByStage && stats.openDealsByStage.length > 0 ? [
            ['DEAL PIPELINE BREAKDOWN BY STAGE'],
            ['Stage Name', 'Active Deals Count', 'Pipeline Value (INR)'],
            ...stats.openDealsByStage.map(s => [
                s.stage ?? '',
                s.count ?? 0,
                s.amount ?? 0
            ]),
            []
        ] : []),
        ['RECENT ACTIVITIES LOG'],
        [
            'Subject',
            'Activity Type',
            'Account Name',
            'Contact Person',
            'Associated Deal',
            'Activity Date & Time'
        ],
        ...((stats?.recentActivities && stats.recentActivities.length > 0)
            ? stats.recentActivities.map(a => [
                a.subject ?? '',
                a.type ?? '',
                a.accountName ?? '',
                a.contactName ?? '',
                a.dealTitle ?? '',
                a.createdAt ? new Date(a.createdAt).toLocaleString('en-IN') : ''
            ])
            : [['No recent activities found', '', '', '', '', '']]
        )
    ]

    const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `crm-report-${date.replace(/\//g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
}

// ─── Component ────────────────────────────────────────────────────────────────
// Usage: <DownloadReport stats={stats} />
export default function DownloadReport({ stats }) {
    const [open, setOpen] = useState(false)
    const [exportModalOpen, setExportModalOpen] = useState(false)
    const [pdfDownloading, setPdfDownloading] = useState(false)
    const [excelDownloading, setExcelDownloading] = useState(false)
    const [zipDownloading, setZipDownloading] = useState(false)
    const ref = useRef(null)
    const name = useSelector(state => state.auth.name)
    const role = useSelector(state => state.auth.role)
    const entitlements = useSelector(state => state.auth.entitlements)
    const isAdminOrAbove = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN' || role === 'SUPER_ADMIN'

    const guardReportFeature = () => {
        if (!isFeatureEnabled(entitlements, 'pdfReports')) {
            setOpen(false)
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'PDF & Excel Reports')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return false
        }
        return true
    }

    const { refs, floatingStyles } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: 'bottom-start',
        strategy: 'fixed',
        whileElementsMounted: autoUpdate,
        middleware: [
            offset(6),
            flip({ padding: 8 }),
            shift({ padding: 8 })
        ]
    })

    useEffect(() => {
        const handler = (e) => {
            const wrapper = ref.current;
            const floating = refs.floating.current;
            if (wrapper && !wrapper.contains(e.target) && (!floating || !floating.contains(e.target))) {
                setOpen(false)
            }
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [refs.floating])

    const pdfJobUrls = {
        startUrl: '/api/dashboard/report/pdf/async',
        statusUrl: (jobId) => `/api/dashboard/report/pdf/async/${jobId}`,
        downloadUrl: (jobId) => `/api/dashboard/report/pdf/async/${jobId}/download`,
    }

    const handlePdfDownload = async () => {
        if (!guardReportFeature()) return
        setOpen(false)
        setPdfDownloading(true)
        try {
            const { blob, filename } = await downloadPdfAsync(pdfJobUrls)
            const dateStr = new Date().toLocaleDateString('en-IN').replace(/\//g, '-')
            savePdfBlob(blob, filename || `nexus-executive-report-${dateStr}.pdf`)
        } catch (err) {
            window.dispatchEvent(new CustomEvent('crm-api-error', {
                detail: { message: err?.message || 'Failed to download PDF report', status: 500 }
            }))
        } finally {
            setPdfDownloading(false)
        }
    }

    const handlePdfView = async () => {
        if (!guardReportFeature()) return
        setOpen(false)
        setPdfDownloading(true)
        try {
            await openPdfAsync(pdfJobUrls)
        } catch (err) {
            window.dispatchEvent(new CustomEvent('crm-api-error', {
                detail: { message: err?.message || 'Failed to view PDF report', status: 500 }
            }))
        } finally {
            setPdfDownloading(false)
        }
    }

    const handleExcelDownload = async () => {
        if (!guardReportFeature()) return
        setOpen(false)
        setExcelDownloading(true)
        try {
            await downloadExcelReport(stats, name)
        } catch (err) {
            console.error('Failed to generate Excel report:', err)
            window.dispatchEvent(new CustomEvent('crm-api-error', {
                detail: { message: err?.message || 'Failed to generate Excel (.xlsx) report', status: 500 }
            }))
        } finally {
            setExcelDownloading(false)
        }
    }

    const handleFullZipExport = async () => {
        if (!guardReportFeature()) return
        setOpen(false)
        setZipDownloading(true)
        try {
            await downloadAuthenticatedBlob('/api/export/bundle', {}, 'crm-company-data-export.zip', 'application/zip')
            toast.success('Full company CRM data ZIP exported')
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || 'Failed to export company data ZIP')
        } finally {
            setZipDownloading(false)
        }
    }

    const isBusy = pdfDownloading || excelDownloading || zipDownloading

    return (
        <div className="relative" ref={ref}>
            <button
                ref={refs.setReference}
                onClick={() => setOpen(o => !o)}
                className="crm-btn-ghost flex items-center gap-2"
                disabled={isBusy}
            >
                <span className="material-symbols-outlined text-[16px]">
                    {isBusy ? 'hourglass_empty' : 'cloud_download'}
                </span>
                {zipDownloading ? 'Exporting ZIP...' : pdfDownloading ? 'Generating PDF...' : excelDownloading ? 'Generating Excel...' : 'Data Export'}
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
                            minWidth: '255px',
                            zIndex: 99999,
                            ...floatingStyles
                        }}
                    >
                        {isAdminOrAbove && (
                            <>
                                <p className="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: T.primary }}>
                                    Full Company Data Export
                                </p>

                                <button
                                    onClick={handleFullZipExport}
                                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                                    style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                                    onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                >
                                    <span className="material-symbols-outlined text-[18px]" style={{ color: T.primary }}>archive</span>
                                    Export All Data (.zip)
                                    <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>24 Modules</span>
                                </button>

                                <button
                                    onClick={() => {
                                        if (!guardReportFeature()) return
                                        setOpen(false)
                                        setExportModalOpen(true)
                                    }}
                                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                                    style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                                    onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                >
                                    <span className="material-symbols-outlined text-[18px]" style={{ color: '#0284c7' }}>dataset</span>
                                    Export Leads, Deals, Contacts...
                                    <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>Custom</span>
                                </button>

                                <div style={{ height: '1px', background: T.border || '#cbd5e1', margin: '4px 0' }} />
                            </>
                        )}

                        <p className="px-4 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: T.textMuted || '#737686' }}>
                            Analytics Report
                        </p>

                        <button
                            onClick={handlePdfView}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: '#0369a1' }}>visibility</span>
                            View PDF
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>Open in tab</span>
                        </button>

                        <div style={{ height: '1px', background: T.borderSubtle || '#eff4ff', margin: '0 12px' }} />

                        <button
                            onClick={handlePdfDownload}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: '#ba1a1a' }}>picture_as_pdf</span>
                            PDF
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>Multi-page</span>
                        </button>

                        <div style={{ height: '1px', background: T.borderSubtle || '#eff4ff', margin: '0 12px' }} />

                        <button
                            onClick={handleExcelDownload}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: '#15803d' }}>table_chart</span>
                            Excel (.xlsx)
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>Styled Workbook</span>
                        </button>

                        <div style={{ height: '1px', background: T.borderSubtle || '#eff4ff', margin: '0 12px' }} />

                        <button
                            onClick={() => { if (!guardReportFeature()) return; downloadCSV(stats, name); setOpen(false) }}
                            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold text-left transition-colors"
                            style={{ color: T.textPrimary || '#0b1c30', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh || '#f8f9ff'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                            <span className="material-symbols-outlined text-[18px]" style={{ color: '#64748B' }}>text_snippet</span>
                            Dashboard CSV (.csv)
                            <span className="ml-auto text-[10px] font-normal" style={{ color: T.textMuted || '#737686' }}>KPIs</span>
                        </button>

                        <div className="pb-1" />
                    </div>
                </FloatingPortal>
            )}

            {exportModalOpen && (
                <FloatingPortal>
                    <div
                        className="fixed inset-0 z-[115] flex items-center justify-center p-4"
                        style={{ background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)' }}
                        onClick={() => setExportModalOpen(false)}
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
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Company Data Export Center</h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setExportModalOpen(false)}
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
