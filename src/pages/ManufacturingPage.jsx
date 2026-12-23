import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../api'
import manufacturingAPI from '../api/manufacturing'
import tallyAPI from '../api/tally'
import busyAPI from '../api/busy'
import { T } from '../constants/theme'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../utils/licensing'
import TopBar from '../components/TopBar'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import AppIcon from '../components/ui/AppIcon'
import SearchableSelect from '../components/SearchableSelect'
import SampleTrackerSection from '../components/manufacturing/SampleTrackerSection'

const fmtInr = (val) => `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`

const URGENCY_STYLES = {
    OVERDUE: { label: 'Overdue Reorder', bg: 'rgba(244,63,94,0.14)', color: '#E11D48' },
    DUE_SOON: { label: 'Due Soon', bg: 'rgba(245,158,11,0.15)', color: '#D97706' },
    ON_TRACK: { label: 'On Track', bg: 'rgba(16,185,129,0.14)', color: '#059669' },
}

const CONTRACT_ALERTS = {
    OK: { label: 'Healthy', bg: 'rgba(16,185,129,0.14)', color: '#059669' },
    WARNING: { label: '80%+ / Expiring', bg: 'rgba(245,158,11,0.16)', color: '#D97706' },
    EXPIRED: { label: 'Expired', bg: 'rgba(244,63,94,0.14)', color: '#E11D48' },
    EXHAUSTED: { label: 'Exhausted', bg: 'rgba(148,163,184,0.16)', color: '#64748B' },
}

const STOCK_BADGES = {
    CRITICAL: { label: 'Critical / Zero ATP', bg: 'rgba(244,63,94,0.15)', color: '#E11D48' },
    BELOW_ROL: { label: 'Below ROL', bg: 'rgba(245,158,11,0.16)', color: '#D97706' },
    HEALTHY: { label: 'Healthy', bg: 'rgba(16,185,129,0.14)', color: '#059669' },
}

export default function ManufacturingPage() {
    const navigate = useNavigate()
    const role = useSelector((s) => s.auth?.role)
    const entitlements = useSelector((s) => s.auth?.entitlements)

    const isSuperAdmin = role === 'SUPER_ADMIN'
    const isAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN' || isSuperAdmin
    const canReorder = isSuperAdmin || isFeatureEnabled(entitlements, 'manufacturingReorder')
    const canSample = isSuperAdmin || isFeatureEnabled(entitlements, 'manufacturingSampling')

    const [activeTab, setActiveTab] = useState(canReorder ? 'reorders' : 'samples')
    const [loading, setLoading] = useState(canReorder)
    const [overview, setOverview] = useState({
        summary: {},
        reorderPredictions: [],
        blanketContracts: [],
        stockAlerts: [],
    })

    // Filters
    const [urgencyFilter, setUrgencyFilter] = useState('ALL')
    const [searchQuery, setSearchQuery] = useState('')
    const [actionBusy, setActionBusy] = useState(false)

    // Blanket contract creation modal state
    const [contractModalOpen, setContractModalOpen] = useState(false)
    const [accountOptions, setAccountOptions] = useState([])
    const [contractForm, setContractForm] = useState({
        accountId: '',
        contractNumber: '',
        title: '',
        itemName: '',
        contractedQty: '1000',
        unit: 'Nos',
        unitRate: '',
        gstRate: '18',
        hsnCode: '',
        validFrom: new Date().toISOString().slice(0, 10),
        validTo: '',
        notes: '',
    })

    // Blanket release call-off modal state
    const [releaseTarget, setReleaseTarget] = useState(null)
    const [releaseQty, setReleaseQty] = useState('')

    // Stock ROL inline policy edit
    const [editingStockKey, setEditingStockKey] = useState(null)
    const [stockDraft, setStockDraft] = useState({
        reorderLevel: '0',
        minOrderQty: '1',
        leadTimeDays: '7',
        safetyStock: '0',
    })

    const loadOverview = useCallback(async () => {
        if (!canReorder) {
            setLoading(false)
            return
        }
        try {
            const data = await manufacturingAPI.getOverview()
            setOverview({
                summary: data?.summary || {},
                reorderPredictions: Array.isArray(data?.reorderPredictions) ? data.reorderPredictions : [],
                blanketContracts: Array.isArray(data?.blanketContracts) ? data.blanketContracts : [],
                stockAlerts: Array.isArray(data?.stockAlerts) ? data.stockAlerts : [],
            })
        } catch (err) {
            if (err?.response?.status !== 402) {
                toast.error(err?.userMessage || 'Failed to load manufacturing hub data')
            }
        } finally {
            setLoading(false)
        }
    }, [canReorder])

    useEffect(() => {
        if (!canReorder) return
        const t = setTimeout(() => { loadOverview() }, 0)
        return () => clearTimeout(t)
    }, [canReorder, loadOverview])

    const searchAccounts = useCallback(async (q) => {
        try {
            const res = await api.get('/api/accounts', { params: { search: q, page: 0, size: 15 } })
            const list = res?.data?.content || res?.data || []
            return list.map(a => ({ id: a.id, label: a.name, sublabel: a.city || a.gstin || '' }))
        } catch {
            return []
        }
    }, [])

    useEffect(() => {
        if (!contractModalOpen || accountOptions.length > 0) return
        searchAccounts('').then(setAccountOptions).catch(() => {})
    }, [contractModalOpen, accountOptions.length, searchAccounts])

    const summary = overview.summary || {}

    const filteredPredictions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        return overview.reorderPredictions.filter(p => {
            if (urgencyFilter !== 'ALL' && p.urgency !== urgencyFilter) return false
            if (!q) return true
            return (
                String(p.accountName || '').toLowerCase().includes(q) ||
                String(p.itemName || '').toLowerCase().includes(q) ||
                String(p.partyLedgerName || '').toLowerCase().includes(q)
            )
        })
    }, [overview.reorderPredictions, urgencyFilter, searchQuery])

    const filteredStock = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        if (!q) return overview.stockAlerts
        return overview.stockAlerts.filter(s =>
            String(s.itemName || '').toLowerCase().includes(q) ||
            String(s.itemCode || '').toLowerCase().includes(q)
        )
    }, [overview.stockAlerts, searchQuery])

    const handleRepeatDeal = async (row) => {
        setActionBusy(true)
        try {
            const res = await manufacturingAPI.createRepeatDeal({
                accountId: row.accountId,
                partyLedgerName: row.partyLedgerName,
                accountName: row.accountName,
                itemName: row.itemName,
                quantity: row.lastQty || row.avgQty || 1,
                rate: row.lastRate || 0,
                historyId: row.latestHistoryId,
            })
            toast.success(`Repeat Quote Deal created: ${res?.title || '#' + res?.dealId}`)
            navigate(res?.dealId ? `/deals?dealId=${res.dealId}&tab=quote` : '/deals')
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to create repeat deal')
        } finally {
            setActionBusy(false)
        }
    }

    const handleCreateContract = async (e) => {
        e.preventDefault()
        if (!contractForm.accountId) {
            toast.error('Please select a customer account')
            return
        }
        setActionBusy(true)
        try {
            await manufacturingAPI.createBlanketContract({
                accountId: Number(contractForm.accountId),
                contractNumber: contractForm.contractNumber || undefined,
                title: contractForm.title || undefined,
                itemName: contractForm.itemName,
                contractedQty: Number(contractForm.contractedQty),
                unit: contractForm.unit || 'Nos',
                unitRate: Number(contractForm.unitRate || 0),
                gstRate: Number(contractForm.gstRate || 18),
                hsnCode: contractForm.hsnCode || undefined,
                validFrom: contractForm.validFrom || undefined,
                validTo: contractForm.validTo || undefined,
                notes: contractForm.notes || undefined,
            })
            toast.success('Blanket Rate Contract created')
            setContractModalOpen(false)
            loadOverview()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to create blanket contract')
        } finally {
            setActionBusy(false)
        }
    }

    const handleReleaseOrder = async (e) => {
        e.preventDefault()
        if (!releaseTarget) return
        setActionBusy(true)
        try {
            const res = await manufacturingAPI.releaseBlanketOrder(releaseTarget.id, Number(releaseQty))
            toast.success(
                `Call-Off Deal #${res?.dealId} created (${res?.contract?.releasedQty ?? releaseQty} / ${releaseTarget.contractedQty})`
            )
            setReleaseTarget(null)
            setReleaseQty('')
            if (res?.dealId) {
                navigate(`/deals?dealId=${res.dealId}&tab=quote`)
                return
            }
            loadOverview()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to release blanket call-off order')
        } finally {
            setActionBusy(false)
        }
    }

    const handleSaveStockPolicy = async (row) => {
        setActionBusy(true)
        try {
            await manufacturingAPI.updateStockPolicy(row.provider, row.itemId, {
                reorderLevel: Number(stockDraft.reorderLevel || 0),
                minOrderQty: Number(stockDraft.minOrderQty || 1),
                leadTimeDays: Number(stockDraft.leadTimeDays || 7),
                safetyStock: Number(stockDraft.safetyStock || 0),
            })
            toast.success(`Updated ROL policy for ${row.itemName}`)
            setEditingStockKey(null)
            loadOverview()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to update stock ROL policy')
        } finally {
            setActionBusy(false)
        }
    }

    const handleTriggerErpInvoiceSync = async () => {
        setActionBusy(true)
        try {
            const activeErp = String(summary.activeErp || 'TALLY_PRIME').toUpperCase()
            const client = activeErp === 'BUSY_ERP' ? busyAPI : tallyAPI
            await client.sendBridgeCommand('SYNC_INVOICES')
            toast.success(`Invoice history pull command queued for ${activeErp === 'BUSY_ERP' ? 'BUSY' : 'TallyPrime'} bridge`)
        } catch (err) {
            toast.error(err?.userMessage || 'Could not queue ERP invoice sync')
        } finally {
            setActionBusy(false)
        }
    }

    const renderFeatureLockCard = (featureKey, defaultLabel, desc) => {
        const meta = resolveFeatureMeta(entitlements, featureKey, defaultLabel)
        return (
            <div
                className="p-8 rounded-2xl border text-center flex flex-col items-center gap-3"
                style={{ background: T.surface, borderColor: T.border }}
            >
                <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center"
                    style={{ background: T.primaryDim, color: T.primary }}
                >
                    <AppIcon name="lock" className="text-[24px]" />
                </div>
                <h3 className="text-base font-black" style={{ color: T.textPrimary }}>{defaultLabel}</h3>
                <p className="text-xs max-w-lg leading-relaxed" style={{ color: T.textSecondary }}>{desc}</p>
                <button
                    type="button"
                    onClick={() => triggerUpgradePrompt(meta)}
                    className="mt-1 px-5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    style={{ background: T.primary }}
                >
                    <AppIcon name="workspace_premium" className="text-[16px]" />
                    Upgrade Plan to Enable
                </button>
            </div>
        )
    }

    const TABS = [
        { id: 'reorders', label: 'Due to Reorder', icon: 'trending_up', count: (summary.overdueCount || 0) + (summary.dueSoonCount || 0), locked: !canReorder },
        { id: 'contracts', label: 'Blanket Contracts', icon: 'handshake', count: summary.activeContractsCount || 0, locked: !canReorder },
        { id: 'stock', label: 'Stock ROL & ATP', icon: 'inventory_2', count: summary.lowStockAlertsCount || 0, locked: !canReorder },
        { id: 'samples', label: 'Multi-Sampling Hub', icon: 'science', count: null, locked: !canSample },
    ]

    return (
        <div className="min-h-screen" style={{ background: 'var(--crm-bg)' }}>
            <TopBar />
            <main className="p-4 sm:p-8 flex flex-col gap-6">
                <PageHeroBanner
                    icon="category"
                    title="Manufacturing Reorder, Contracts & QC"
                    subtitle="Predict repeat industrial & textile reorders from live ERP invoices, track blanket rate drawdowns, monitor Stock ATP/ROL, and govern multi-round sampling."
                    badge={summary.activeErp === 'BUSY_ERP' ? 'BUSY ERP Linked' : (summary.activeErp === 'TALLY_PRIME' ? 'TallyPrime Linked' : 'ERP Ready')}
                    stats={[
                        { label: 'Overdue Reorders', value: String(summary.overdueCount ?? 0), icon: 'warning', color: '#FB7185' },
                        { label: 'Due Pipeline', value: fmtInr(summary.estimatedReorderValue ?? 0), icon: 'payments', color: '#34D399' },
                        { label: 'Low Stock / ROL', value: String(summary.lowStockAlertsCount ?? 0), icon: 'inventory_2', color: '#FBBF24' },
                    ]}
                    actions={
                        isAdmin && canReorder && (
                            <button
                                type="button"
                                disabled={actionBusy}
                                onClick={handleTriggerErpInvoiceSync}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: '1px solid rgba(255,255,255,0.28)' }}
                            >
                                <AppIcon name="sync" className="text-[15px]" />
                                Sync ERP Invoices
                            </button>
                        )
                    }
                />

                {/* Sub-navigation Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 p-1 rounded-xl border" style={{ background: T.surface, borderColor: T.border }}>
                        {TABS.map(tab => {
                            const active = activeTab === tab.id
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTab(tab.id)}
                                    className="px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                                    style={{
                                        background: active ? T.primary : 'transparent',
                                        color: active ? '#fff' : T.textSecondary,
                                    }}
                                >
                                    <AppIcon name={tab.icon} className="text-[15px]" />
                                    <span>{tab.label}</span>
                                    {tab.locked && <AppIcon name="lock" className="text-[13px]" />}
                                    {!tab.locked && tab.count !== null && (
                                        <span
                                            className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold"
                                            style={{
                                                background: active ? 'rgba(255,255,255,0.22)' : T.surfaceHigh,
                                                color: active ? '#fff' : T.textPrimary,
                                            }}
                                        >
                                            {tab.count}
                                        </span>
                                    )}
                                </button>
                            )
                        })}
                    </div>

                    {activeTab !== 'samples' && (
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            placeholder="Search account, item or SKU..."
                            className="w-full sm:w-64 px-3 py-2 rounded-xl border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    )}
                </div>

                {/* Tab 1: Due to Reorder */}
                {activeTab === 'reorders' && (
                    !canReorder
                        ? renderFeatureLockCard(
                            'manufacturingReorder',
                            'Reorder Cadence Intelligence & 1-Click Repeat Quote',
                            'Automatically compute buyer x item reorder cycles from historical TallyPrime & BUSY invoices and convert overdue customers into pre-filled repeat deals.'
                        )
                        : (
                            <div className="p-5 rounded-2xl border flex flex-col gap-4" style={{ background: T.surface, borderColor: T.border }}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {['ALL', 'OVERDUE', 'DUE_SOON', 'ON_TRACK'].map(key => (
                                            <button
                                                key={key}
                                                type="button"
                                                onClick={() => setUrgencyFilter(key)}
                                                className="px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer"
                                                style={{
                                                    background: urgencyFilter === key ? T.primaryDim : T.surfaceHigh,
                                                    borderColor: urgencyFilter === key ? T.primary : T.borderSubtle,
                                                    color: urgencyFilter === key ? T.primary : T.textSecondary,
                                                }}
                                            >
                                                {key.replace(/_/g, ' ')}
                                            </button>
                                        ))}
                                    </div>
                                    <span className="text-xs" style={{ color: T.textMuted }}>
                                        Analysed {summary.totalHistoryLines ?? 0} ERP invoice lines
                                    </span>
                                </div>

                                {loading ? (
                                    <div className="py-12 text-center text-xs" style={{ color: T.textMuted }}>Calculating reorder cadences...</div>
                                ) : filteredPredictions.length === 0 ? (
                                    <div className="py-12 text-center text-xs" style={{ color: T.textMuted }}>
                                        No reorder cadence records yet. Sync ERP Sales Invoices from Tally/BUSY bridge or fulfill a CRM invoice to populate automatic reorder tracking.
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                            <thead>
                                                <tr className="border-b text-[10px] uppercase tracking-wider" style={{ borderColor: T.border, color: T.textMuted }}>
                                                    <th className="py-2.5 px-3">Customer / Ledger</th>
                                                    <th className="py-2.5 px-3">Item / SKU</th>
                                                    <th className="py-2.5 px-3 text-right">Cadence</th>
                                                    <th className="py-2.5 px-3">Last Order</th>
                                                    <th className="py-2.5 px-3">Next Expected</th>
                                                    <th className="py-2.5 px-3 text-right">Last Qty & Value</th>
                                                    <th className="py-2.5 px-3">Urgency</th>
                                                    <th className="py-2.5 px-3 text-right">Action</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredPredictions.map((row, idx) => {
                                                    const st = URGENCY_STYLES[row.urgency] || URGENCY_STYLES.ON_TRACK
                                                    return (
                                                        <tr key={`${row.latestHistoryId || idx}-${row.itemName}`} className="border-b" style={{ borderColor: T.borderSubtle }}>
                                                            <td className="py-3 px-3 font-bold" style={{ color: T.textPrimary }}>
                                                                {row.accountName}
                                                            </td>
                                                            <td className="py-3 px-3">
                                                                <p className="font-semibold" style={{ color: T.textPrimary }}>{row.itemName}</p>
                                                                {row.itemCode && <p className="text-[10px] font-mono" style={{ color: T.textMuted }}>{row.itemCode}</p>}
                                                            </td>
                                                            <td className="py-3 px-3 text-right font-mono" style={{ color: T.textSecondary }}>
                                                                {row.avgCycleDays}d ({row.orderCount}x)
                                                            </td>
                                                            <td className="py-3 px-3" style={{ color: T.textSecondary }}>
                                                                <div>{row.lastOrderDate}</div>
                                                                {row.lastVoucherNumber && <div className="text-[10px] font-mono" style={{ color: T.textMuted }}>{row.lastVoucherNumber}</div>}
                                                            </td>
                                                            <td className="py-3 px-3 font-semibold" style={{ color: T.textPrimary }}>
                                                                {row.nextExpectedDate}
                                                                <div className="text-[10px]" style={{ color: T.textMuted }}>
                                                                    {row.daysUntilDue < 0 ? `${Math.abs(row.daysUntilDue)}d overdue` : `in ${row.daysUntilDue}d`}
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-3 text-right">
                                                                <div className="font-bold" style={{ color: T.textPrimary }}>{fmtInr(row.estimatedOrderValue)}</div>
                                                                <div className="text-[10px]" style={{ color: T.textMuted }}>{row.lastQty} @ {fmtInr(row.lastRate)}</div>
                                                            </td>
                                                            <td className="py-3 px-3">
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: st.bg, color: st.color }}>
                                                                    {st.label}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-3 text-right">
                                                                <button
                                                                    type="button"
                                                                    disabled={actionBusy}
                                                                    onClick={() => handleRepeatDeal(row)}
                                                                    className="px-3 py-1.5 rounded-lg text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                                                    style={{ background: T.primary }}
                                                                >
                                                                    <AppIcon name="add_shopping_cart" className="text-[13px]" />
                                                                    Repeat Quote
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    )
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )
                )}

                {/* Tab 2: Blanket Rate Contracts */}
                {activeTab === 'contracts' && (
                    !canReorder
                        ? renderFeatureLockCard(
                            'manufacturingReorder',
                            'Blanket Rate Contracts & Call-Off Drawdowns',
                            'Lock annual rate contracts with buyers, monitor remaining contracted balance vs 80% / 30-day alerts, and create 1-click call-off release deals.'
                        )
                        : (
                            <div className="flex flex-col gap-4">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Customer Blanket Rate Contracts</h3>
                                    <button
                                        type="button"
                                        data-testid="new-blanket-contract-btn"
                                        onClick={() => setContractModalOpen(!contractModalOpen)}
                                        className="px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                        style={{ background: T.primary }}
                                    >
                                        <AppIcon name={contractModalOpen ? 'close' : 'add'} className="text-[15px]" />
                                        {contractModalOpen ? 'Close Form' : 'New Blanket Contract'}
                                    </button>
                                </div>

                                {contractModalOpen && (
                                    <form
                                        onSubmit={handleCreateContract}
                                        className="p-5 rounded-2xl border grid grid-cols-1 sm:grid-cols-3 gap-3"
                                        style={{ background: T.surface, borderColor: T.border }}
                                    >
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Customer Account *</label>
                                            <SearchableSelect
                                                value={contractForm.accountId}
                                                onChange={(val) => setContractForm(prev => ({ ...prev, accountId: val || '' }))}
                                                options={accountOptions}
                                                onSearch={searchAccounts}
                                                placeholder="Search account..."
                                                compact
                                                fullWidth
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Item Name *</label>
                                            <input
                                                type="text"
                                                required
                                                value={contractForm.itemName}
                                                onChange={e => setContractForm(prev => ({ ...prev, itemName: e.target.value }))}
                                                placeholder="Contracted SKU / Product"
                                                className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Contract Title / Ref</label>
                                            <input
                                                type="text"
                                                value={contractForm.title}
                                                onChange={e => setContractForm(prev => ({ ...prev, title: e.target.value }))}
                                                placeholder="Annual Rate Agreement FY26-27"
                                                className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Contracted Qty *</label>
                                            <input
                                                type="number"
                                                min="1"
                                                step="0.01"
                                                required
                                                value={contractForm.contractedQty}
                                                onChange={e => setContractForm(prev => ({ ...prev, contractedQty: e.target.value }))}
                                                className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Locked Unit Rate (₹) *</label>
                                            <input
                                                type="number"
                                                min="0.01"
                                                step="0.01"
                                                required
                                                value={contractForm.unitRate}
                                                onChange={e => setContractForm(prev => ({ ...prev, unitRate: e.target.value }))}
                                                className="w-full px-3 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Unit</label>
                                                <input
                                                    type="text"
                                                    value={contractForm.unit}
                                                    onChange={e => setContractForm(prev => ({ ...prev, unit: e.target.value }))}
                                                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase mb-1" style={{ color: T.textMuted }}>Valid To</label>
                                                <input
                                                    type="date"
                                                    value={contractForm.validTo}
                                                    onChange={e => setContractForm(prev => ({ ...prev, validTo: e.target.value }))}
                                                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                />
                                            </div>
                                        </div>
                                        <div className="sm:col-span-3 flex justify-end gap-2">
                                            <button
                                                type="submit"
                                                disabled={actionBusy}
                                                className="px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                                style={{ background: T.primary }}
                                            >
                                                {actionBusy ? 'Saving...' : 'Save Contract'}
                                            </button>
                                        </div>
                                    </form>
                                )}

                                {releaseTarget && (
                                    <form
                                        onSubmit={handleReleaseOrder}
                                        className="p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3"
                                        style={{ background: T.primaryDim, borderColor: T.primary }}
                                    >
                                        <div className="text-xs">
                                            <strong style={{ color: T.textPrimary }}>
                                                Release Call-Off Order: {releaseTarget.itemName} ({releaseTarget.accountName})
                                            </strong>
                                            <span className="ml-2" style={{ color: T.textSecondary }}>
                                                Remaining: {releaseTarget.remainingQty} {releaseTarget.unit} @ {fmtInr(releaseTarget.unitRate)}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="number"
                                                min="0.01"
                                                max={releaseTarget.remainingQty}
                                                step="0.01"
                                                required
                                                value={releaseQty}
                                                onChange={e => setReleaseQty(e.target.value)}
                                                placeholder="Release Qty"
                                                className="w-32 px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                            />
                                            <button
                                                type="submit"
                                                disabled={actionBusy}
                                                className="px-3 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer"
                                                style={{ background: '#059669' }}
                                            >
                                                Create Call-Off Deal
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setReleaseTarget(null)}
                                                className="px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textSecondary }}
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </form>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {overview.blanketContracts.length === 0 ? (
                                        <div
                                            className="md:col-span-2 p-10 rounded-2xl border text-center text-xs"
                                            style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
                                        >
                                            No blanket rate contracts found. Create an annual rate agreement above to track contracted qty, locked rates, and call-off drawdowns.
                                        </div>
                                    ) : (
                                        overview.blanketContracts.map(c => {
                                            const alert = CONTRACT_ALERTS[c.alertLevel] || CONTRACT_ALERTS.OK
                                            const canRelease = c.status === 'ACTIVE' && Number(c.remainingQty || 0) > 0
                                            return (
                                                <div
                                                    key={c.id}
                                                    className="p-4 rounded-2xl border flex flex-col gap-3"
                                                    style={{ background: T.surface, borderColor: T.border }}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div>
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded" style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                                                    {c.contractNumber}
                                                                </span>
                                                                <span className="text-xs font-black" style={{ color: T.textPrimary }}>{c.accountName}</span>
                                                            </div>
                                                            <p className="text-sm font-bold mt-1" style={{ color: T.textPrimary }}>{c.itemName}</p>
                                                            {c.title && <p className="text-[11px]" style={{ color: T.textMuted }}>{c.title}</p>}
                                                        </div>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0" style={{ background: alert.bg, color: alert.color }}>
                                                            {alert.label}
                                                        </span>
                                                    </div>

                                                    <div>
                                                        <div className="flex justify-between text-[11px] mb-1">
                                                            <span style={{ color: T.textSecondary }}>
                                                                Released: <strong>{c.releasedQty}</strong> / {c.contractedQty} {c.unit} ({c.utilizationPercent}%)
                                                            </span>
                                                            <span className="font-bold" style={{ color: T.primary }}>
                                                                Remaining: {c.remainingQty} {c.unit}
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: T.surfaceHigh }}>
                                                            <div
                                                                className="h-full rounded-full transition-all"
                                                                style={{
                                                                    width: `${c.utilizationPercent || 0}%`,
                                                                    background: c.utilizationPercent >= 80 ? '#d97706' : T.primary,
                                                                }}
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center justify-between pt-2 border-t text-xs" style={{ borderColor: T.borderSubtle }}>
                                                        <div style={{ color: T.textSecondary }}>
                                                            Rate: <strong style={{ color: T.textPrimary }}>{fmtInr(c.unitRate)}/{c.unit}</strong>
                                                            {c.validTo && <span className="ml-2 text-[11px]" style={{ color: T.textMuted }}>Valid till {c.validTo}</span>}
                                                        </div>
                                                        {canRelease && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setReleaseTarget(c)
                                                                    setReleaseQty(String(Math.min(Number(c.remainingQty || 0), 100)))
                                                                }}
                                                                className="px-3 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer"
                                                                style={{ background: T.primary }}
                                                            >
                                                                Release Call-Off
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            )
                                        })
                                    )}
                                </div>
                            </div>
                        )
                )}

                {/* Tab 3: Live ERP Stock ROL & ATP */}
                {activeTab === 'stock' && (
                    !canReorder
                        ? renderFeatureLockCard(
                            'manufacturingReorder',
                            'ERP Stock Reorder Level (ROL) & Available-to-Promise (ATP)',
                            'Compare live TallyPrime / BUSY physical closing stock against open CRM Deal commitments and configure ROL, Safety Stock, MOQ and supplier Lead Time.'
                        )
                        : (
                            <div className="p-5 rounded-2xl border overflow-x-auto" style={{ background: T.surface, borderColor: T.border }}>
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b text-[10px] uppercase tracking-wider" style={{ borderColor: T.border, color: T.textMuted }}>
                                            <th className="py-2.5 px-3">Stock Item</th>
                                            <th className="py-2.5 px-3 text-right">ERP On-Hand</th>
                                            <th className="py-2.5 px-3 text-right">CRM Committed</th>
                                            <th className="py-2.5 px-3 text-right">ATP Net</th>
                                            <th className="py-2.5 px-3 text-right">ROL / Safety</th>
                                            <th className="py-2.5 px-3 text-right">MOQ / Lead</th>
                                            <th className="py-2.5 px-3">Status</th>
                                            {isAdmin && <th className="py-2.5 px-3 text-right">Policy</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredStock.map(row => {
                                            const key = `${row.provider}-${row.itemId}`
                                            const st = STOCK_BADGES[row.stockStatus] || STOCK_BADGES.HEALTHY
                                            const editing = editingStockKey === key
                                            return (
                                                <tr key={key} className="border-b" style={{ borderColor: T.borderSubtle }}>
                                                    <td className="py-3 px-3">
                                                        <div className="font-bold" style={{ color: T.textPrimary }}>{row.itemName}</div>
                                                        <div className="text-[10px]" style={{ color: T.textMuted }}>{row.provider} • {row.unit}</div>
                                                    </td>
                                                    <td className="py-3 px-3 text-right font-mono" style={{ color: T.textPrimary }}>{row.onHandQty}</td>
                                                    <td className="py-3 px-3 text-right font-mono" style={{ color: T.textSecondary }}>{row.committedQty}</td>
                                                    <td className="py-3 px-3 text-right font-mono font-black" style={{ color: Number(row.availableToPromise) <= 0 ? '#E11D48' : T.textPrimary }}>
                                                        {row.availableToPromise}
                                                    </td>
                                                    <td className="py-3 px-3 text-right">
                                                        {editing ? (
                                                            <div className="flex justify-end gap-1">
                                                                <input
                                                                    type="number"
                                                                    value={stockDraft.reorderLevel}
                                                                    onChange={e => setStockDraft(p => ({ ...p, reorderLevel: e.target.value }))}
                                                                    className="w-16 px-1.5 py-1 rounded border text-right text-xs"
                                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                                    title="Reorder Level"
                                                                />
                                                                <input
                                                                    type="number"
                                                                    value={stockDraft.safetyStock}
                                                                    onChange={e => setStockDraft(p => ({ ...p, safetyStock: e.target.value }))}
                                                                    className="w-16 px-1.5 py-1 rounded border text-right text-xs"
                                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                                    title="Safety Stock"
                                                                />
                                                            </div>
                                                        ) : (
                                                            <span style={{ color: T.textSecondary }}>{row.reorderLevel} / {row.safetyStock}</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 text-right">
                                                        {editing ? (
                                                            <div className="flex justify-end gap-1">
                                                                <input
                                                                    type="number"
                                                                    value={stockDraft.minOrderQty}
                                                                    onChange={e => setStockDraft(p => ({ ...p, minOrderQty: e.target.value }))}
                                                                    className="w-14 px-1.5 py-1 rounded border text-right text-xs"
                                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                                    title="MOQ"
                                                                />
                                                                <input
                                                                    type="number"
                                                                    value={stockDraft.leadTimeDays}
                                                                    onChange={e => setStockDraft(p => ({ ...p, leadTimeDays: e.target.value }))}
                                                                    className="w-14 px-1.5 py-1 rounded border text-right text-xs"
                                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                                    title="Lead Days"
                                                                />
                                                            </div>
                                                        ) : (
                                                            <span style={{ color: T.textSecondary }}>{row.minOrderQty} / {row.leadTimeDays}d</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3">
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: st.bg, color: st.color }}>
                                                            {st.label}
                                                        </span>
                                                    </td>
                                                    {isAdmin && (
                                                        <td className="py-3 px-3 text-right">
                                                            {editing ? (
                                                                <div className="inline-flex gap-1">
                                                                    <button
                                                                        type="button"
                                                                        disabled={actionBusy}
                                                                        onClick={() => handleSaveStockPolicy(row)}
                                                                        className="px-2.5 py-1 rounded text-white text-[10px] font-bold cursor-pointer"
                                                                        style={{ background: '#059669' }}
                                                                    >
                                                                        Save
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditingStockKey(null)}
                                                                        className="px-2 py-1 rounded border text-[10px] cursor-pointer"
                                                                        style={{ borderColor: T.border, color: T.textMuted }}
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingStockKey(key)
                                                                        setStockDraft({
                                                                            reorderLevel: String(row.reorderLevel ?? 0),
                                                                            minOrderQty: String(row.minOrderQty ?? 1),
                                                                            leadTimeDays: String(row.leadTimeDays ?? 7),
                                                                            safetyStock: String(row.safetyStock ?? 0),
                                                                        })
                                                                    }}
                                                                    className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                                                    style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                                >
                                                                    Edit ROL
                                                                </button>
                                                            )}
                                                        </td>
                                                    )}
                                                </tr>
                                            )
                                        })}
                                        {filteredStock.length === 0 && (
                                            <tr>
                                                <td colSpan={isAdmin ? 8 : 7} className="py-10 text-center text-xs" style={{ color: T.textMuted }}>
                                                    No ERP stock items synced yet. Connect TallyPrime or BUSY bridge to sync inventory levels.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        )
                )}

                {/* Tab 4: Multi-Sampling Hub */}
                {activeTab === 'samples' && (
                    <div className="p-5 rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                        <SampleTrackerSection showAll />
                    </div>
                )}
            </main>
        </div>
    )
}
