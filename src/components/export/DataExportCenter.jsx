import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSelector } from 'react-redux'
import { toast } from 'react-hot-toast'
import api, { extractApiErrorMessage } from '../../api'
import { T } from '../../constants/theme'
import { downloadAuthenticatedBlob, downloadAuthenticatedCsv } from '../../utils/csvExport'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'

const CATEGORIES = [
    'All',
    'Core CRM',
    'Engagement',
    'Conversations',
    'Files & Compliance',
    'Organization & Config',
]

const DATASET_ICONS = {
    leads: 'person_search',
    contacts: 'groups',
    accounts: 'business',
    deals: 'handshake',
    deal_line_items: 'receipt_long',
    deal_stage_history: 'timeline',
    activities: 'event_note',
    calls: 'call',
    notes: 'sticky_note_2',
    whatsapp_messages: 'chat',
    email_messages: 'mail',
    internal_chat: 'forum',
    documents: 'folder_open',
    support_tickets: 'support_agent',
    audit_logs: 'history',
    consent_logs: 'verified_user',
    data_requests: 'gavel',
    users: 'manage_accounts',
    pipelines: 'linear_scale',
    custom_fields: 'extension',
    email_templates: 'drafts',
    workflow_rules: 'bolt',
    saved_views: 'bookmark',
    billing_invoices: 'receipt',
}

export default function DataExportCenter({ compact = false }) {
    const role = useSelector(s => s.auth.role)
    const entitlements = useSelector(s => s.auth.entitlements)
    const isAdminOrAbove = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN' || role === 'SUPER_ADMIN'
    const exportUnlocked = isFeatureUnlockedStrict(entitlements, 'pdfReports', role)

    const [catalog, setCatalog] = useState(null)
    const [loading, setLoading] = useState(false)
    const [selectedKeys, setSelectedKeys] = useState([])
    const [category, setCategory] = useState('All')
    const [search, setSearch] = useState('')
    const [busyAction, setBusyAction] = useState(null) // 'all' | 'selected' | datasetKey

    const loadCatalog = useCallback(async () => {
        if (!isAdminOrAbove || !exportUnlocked) return
        setLoading(true)
        try {
            const res = await api.get('/api/export/catalog')
            const data = res.data || null
            setCatalog(data)
            const keys = (data?.datasets || []).map(d => d.key)
            setSelectedKeys(keys)
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || 'Failed to load company data export catalog')
        } finally {
            setLoading(false)
        }
    }, [isAdminOrAbove, exportUnlocked])

    useEffect(() => {
        loadCatalog()
    }, [loadCatalog])

    const datasets = useMemo(() => catalog?.datasets || [], [catalog])
    const filteredDatasets = useMemo(() => {
        const q = search.trim().toLowerCase()
        return datasets.filter(d => {
            if (category !== 'All' && d.category !== category) return false
            if (!q) return true
            return (
                d.label?.toLowerCase().includes(q) ||
                d.key?.toLowerCase().includes(q) ||
                d.description?.toLowerCase().includes(q) ||
                d.category?.toLowerCase().includes(q)
            )
        })
    }, [datasets, category, search])

    const promptUpgrade = () => {
        const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'Full Data Export & Reports')
        triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
    }

    const handleDownloadAllZip = async () => {
        if (!exportUnlocked) return promptUpgrade()
        setBusyAction('all')
        try {
            await downloadAuthenticatedBlob('/api/export/bundle', {}, 'crm-company-data-export.zip', 'application/zip')
            toast.success('Full company CRM data ZIP exported')
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || 'Failed to export company data ZIP')
        } finally {
            setBusyAction(null)
        }
    }

    const handleDownloadSelectedZip = async () => {
        if (!exportUnlocked) return promptUpgrade()
        if (selectedKeys.length === 0) {
            toast.error('Select at least one dataset to export')
            return
        }
        setBusyAction('selected')
        try {
            await downloadAuthenticatedBlob(
                '/api/export/bundle',
                { modules: selectedKeys.join(',') },
                'crm-selected-data-export.zip',
                'application/zip'
            )
            toast.success(`Exported ${selectedKeys.length} dataset${selectedKeys.length === 1 ? '' : 's'} as ZIP`)
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || 'Failed to export selected datasets')
        } finally {
            setBusyAction(null)
        }
    }

    const handleDownloadSingleCsv = async (key) => {
        if (!exportUnlocked) return promptUpgrade()
        setBusyAction(key)
        try {
            await downloadAuthenticatedCsv(`/api/export/dataset/${encodeURIComponent(key)}`, {}, `${key}.csv`)
            toast.success(`Downloaded ${key}.csv`)
        } catch (err) {
            toast.error(extractApiErrorMessage(err) || `Failed to export ${key}`)
        } finally {
            setBusyAction(null)
        }
    }

    const toggleKey = (key) => {
        setSelectedKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]))
    }

    if (!isAdminOrAbove) {
        return (
            <div className="p-8 rounded-2xl border text-center" style={{ background: T.surface, borderColor: T.border }}>
                <span className="material-symbols-outlined text-[32px] mb-2" style={{ color: T.warning }}>shield_lock</span>
                <h3 className="text-base font-black" style={{ color: T.textPrimary }}>Admin Access Required</h3>
                <p className="text-xs mt-1 max-w-md mx-auto" style={{ color: T.textMuted }}>
                    Only Company Super Admins and Admins can export full workspace records across all CRM modules.
                </p>
            </div>
        )
    }

    if (!exportUnlocked) {
        return (
            <div className="p-8 rounded-2xl border text-center flex flex-col items-center gap-3" style={{ background: T.surface, borderColor: T.border }}>
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: T.warningDim, color: T.warning }}>
                    <span className="material-symbols-outlined text-[26px]">lock</span>
                </div>
                <h3 className="text-base font-black" style={{ color: T.textPrimary }}>Full Company Data Export Locked</h3>
                <p className="text-xs max-w-lg leading-relaxed" style={{ color: T.textMuted }}>
                    Upgrade your subscription plan to export your entire company database (Leads, Contacts, Accounts, Deals, Activities, Conversations, Documents, Audit Logs &amp; more) as CSV or a complete ZIP backup.
                </p>
                <button
                    type="button"
                    onClick={promptUpgrade}
                    className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-white cursor-pointer"
                    style={{ background: T.primary }}
                >
                    Upgrade Plan in Billing
                </button>
            </div>
        )
    }

    return (
        <div className="flex flex-col gap-5">
            {/* Top Banner & Primary Bulk Export Controls */}
            <div
                className="rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                style={{ background: T.surface, borderColor: T.border }}
            >
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="material-symbols-outlined text-[22px]" style={{ color: T.primary }}>cloud_download</span>
                        <h3 className="text-base font-black" style={{ color: T.textPrimary }}>
                            {catalog?.companyName ? `${catalog.companyName} — Full CRM Data Export` : 'Full CRM Data Export'}
                        </h3>
                        <span
                            className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                            style={{ background: T.primaryDim, color: T.primary }}
                        >
                            {loading ? 'Counting...' : `${Number(catalog?.totalRecords ?? 0).toLocaleString('en-IN')} Total Records · ${datasets.length} Modules`}
                        </span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: T.textMuted }}>
                        Export your entire tenant database cleanly as UTF-8 Excel-ready CSVs or one bundled ZIP archive with manifest metadata. Passwords and integration secrets are automatically excluded.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                        type="button"
                        onClick={loadCatalog}
                        disabled={loading || busyAction !== null}
                        className="px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer"
                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                    >
                        <span className={`material-symbols-outlined text-[15px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
                        Refresh
                    </button>

                    <button
                        type="button"
                        onClick={handleDownloadSelectedZip}
                        disabled={busyAction !== null || selectedKeys.length === 0}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer"
                        style={{ background: T.surfaceRaised, borderColor: T.primary, color: T.primary }}
                    >
                        <span className="material-symbols-outlined text-[16px]">folder_zip</span>
                        {busyAction === 'selected' ? 'Building ZIP...' : `Export Selected (${selectedKeys.length})`}
                    </button>

                    <button
                        type="button"
                        onClick={handleDownloadAllZip}
                        disabled={busyAction !== null || datasets.length === 0}
                        className="px-4 py-2 rounded-xl text-xs font-extrabold text-white flex items-center gap-1.5 cursor-pointer shadow-sm"
                        style={{ background: T.primary }}
                    >
                        <span className="material-symbols-outlined text-[16px]">archive</span>
                        {busyAction === 'all' ? 'Preparing Full ZIP...' : 'Export All Data (.zip)'}
                    </button>
                </div>
            </div>

            {/* Filters + Selection Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {CATEGORIES.map(cat => {
                        const active = category === cat
                        return (
                            <button
                                key={cat}
                                type="button"
                                onClick={() => setCategory(cat)}
                                className="px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors"
                                style={{
                                    background: active ? T.primary : T.surface,
                                    color: active ? '#fff' : T.textSecondary,
                                    borderColor: active ? T.primary : T.border,
                                }}
                            >
                                {cat}
                            </button>
                        )
                    })}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <input
                        type="text"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Filter datasets (Leads, Deals, Chats...)"
                        className="crm-input text-xs py-1.5 px-3 w-56"
                    />
                    <button
                        type="button"
                        onClick={() => setSelectedKeys(datasets.map(d => d.key))}
                        className="text-xs font-bold px-2.5 py-1.5 rounded-lg border cursor-pointer"
                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textSecondary }}
                    >
                        Select All
                    </button>
                    <button
                        type="button"
                        onClick={() => setSelectedKeys([])}
                        className="text-xs font-bold px-2.5 py-1.5 rounded-lg border cursor-pointer"
                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textSecondary }}
                    >
                        Clear
                    </button>
                </div>
            </div>

            {/* Dataset Cards Grid */}
            {loading && datasets.length === 0 ? (
                <div className="p-10 text-center text-xs" style={{ color: T.textMuted }}>
                    Loading all company datasets...
                </div>
            ) : (
                <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3'} gap-3`}>
                    {filteredDatasets.map(ds => {
                        const checked = selectedKeys.includes(ds.key)
                        const isBusy = busyAction === ds.key
                        const icon = DATASET_ICONS[ds.key] || 'table_chart'
                        return (
                            <div
                                key={ds.key}
                                className="rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all"
                                style={{
                                    background: T.surface,
                                    borderColor: checked ? `${T.primary}65` : T.border,
                                }}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleKey(ds.key)}
                                            className="mt-1 w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                                        />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="material-symbols-outlined text-[16px] shrink-0" style={{ color: T.primary }}>
                                                    {icon}
                                                </span>
                                                <span className="text-xs font-black truncate" style={{ color: T.textPrimary }}>
                                                    {ds.label}
                                                </span>
                                            </div>
                                            <p className="text-[11px] mt-1 leading-snug" style={{ color: T.textMuted }}>
                                                {ds.description}
                                            </p>
                                        </div>
                                    </label>
                                    <span
                                        className="px-2 py-0.5 rounded-full text-[10.5px] font-black shrink-0"
                                        style={{
                                            background: ds.count > 0 ? T.successDim : T.surfaceRaised,
                                            color: ds.count > 0 ? T.success : T.textMuted,
                                        }}
                                    >
                                        {Number(ds.count || 0).toLocaleString('en-IN')}
                                    </span>
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                        {ds.category}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => handleDownloadSingleCsv(ds.key)}
                                        disabled={busyAction !== null}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer"
                                        style={{
                                            background: T.surfaceRaised,
                                            borderColor: T.border,
                                            color: T.textPrimary,
                                        }}
                                    >
                                        <span className="material-symbols-outlined text-[14px]">download</span>
                                        {isBusy ? 'Exporting...' : 'CSV'}
                                    </button>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
