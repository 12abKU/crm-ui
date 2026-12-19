import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { T, TAGS, TAG_COLORS, ROW_COLORS } from '../constants/theme'
import TopBar from '../components/TopBar'
import Pagination from '../components/Pagination'
import AccountFormSlide from '../components/account/AccountFormSlide'
import PageHeader from '../components/ui/PageHeader'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import SearchInput from '../components/ui/SearchInput'
import TableShell from '../components/ui/TableShell'
import VirtualTableBody, { virtualRowHandlers } from '../components/ui/VirtualTableBody'
import EmptyTableRow from '../components/ui/EmptyTableRow'
import DeleteIconButton from '../components/ui/DeleteIconButton'
import EntityAvatar from '../components/ui/EntityAvatar'
import BulkActionBar from '../components/ui/BulkActionBar'
import SavedViewsBar from '../components/ui/SavedViewsBar'
import { downloadAuthenticatedCsv } from '../utils/csvExport'
import usePaginatedSearch from '../hooks/usePaginatedSearch'
import { usePermissions } from '../hooks/usePermission'
import api from '../api'
import Skeleton from 'react-loading-skeleton'
import { useDialog } from '../contexts/DialogContext'
import AppIcon from '../components/ui/AppIcon'

const PAGE_SIZE = 20

export default function Accounts() {
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const [editingItem, setEditingItem] = useState(null)

    const handleOpenModal = () => {
        setEditingItem(null)
        setOpen(true)
    }

    const handleEdit = (account, e) => {
        e.stopPropagation()
        setEditingItem(account)
        setOpen(true)
    }

    const [tableHeight, setTableHeight] = useState(window.innerHeight - 380)

    useEffect(() => {
        const handleResize = () => {
            setTableHeight(Math.max(300, window.innerHeight - 380))
        }
        window.addEventListener('resize', handleResize)
        return () => window.removeEventListener('resize', handleResize)
    }, [])

    const can = usePermissions(['ACCOUNTS_CREATE', 'ACCOUNTS_EDIT', 'ACCOUNTS_DELETE'])
    const { confirm } = useDialog()
    const [selectedIds, setSelectedIds] = useState([])
    const [bulkBusy, setBulkBusy] = useState(false)
    const [exportingCsv, setExportingCsv] = useState(false)
    const [teamUsers, setTeamUsers] = useState([])

    useEffect(() => {
        if (can.ACCOUNTS_EDIT) {
            api.get('/api/user/team').then(r => setTeamUsers(r.data ?? [])).catch(() => {})
        }
    }, [can.ACCOUNTS_EDIT])

    const {
        items: accounts,
        setItems: setAccounts,
        page,
        setPage,
        totalPages,
        totalElements,
        loading,
        search,
        setSearch,
        sort,
        setSort,
        toggleSort,
        loadPage,
        goToPage,
        reloadCurrentPage,
        invalidateCacheForKey,
        updateItemInCache,
    } = usePaginatedSearch({ baseUrl: '/api/accounts', pageSize: PAGE_SIZE, cacheKey: 'accounts' })

    const handleAccountSaved = (saved, isEdit) => {
        if (isEdit) {
            updateItemInCache(item => item.id === editingItem.id, item => ({ ...item, ...saved }))
        } else {
            invalidateCacheForKey()
            setPage(0); loadPage(0, search)
        }
        setEditingItem(null)
    }

    const remove = async (id, e) => {
        e.stopPropagation()
        const isConfirmed = await confirm({
            title: 'Delete Account?',
            message: 'Are you sure you want to delete this account? This action cannot be undone.'
        });
        if (!isConfirmed) return;
        await api.delete(`/api/accounts/${id}`)
        const newTotal = totalElements - 1
        const maxPage = Math.max(0, Math.ceil(newTotal / PAGE_SIZE) - 1)
        const targetPage = Math.min(page, maxPage)
        invalidateCacheForKey()
        setPage(targetPage); loadPage(targetPage, search)
    }

    const updateField = async (id, field, value) => {
        if (!can.ACCOUNTS_EDIT) return
        const a = accounts.find(x => x.id === id)
        await api.put(`/api/accounts/${id}`, {
            name: a.name, website: a.website, phone: a.phone,
            industry: a.industry, employeeRange: a.employeeRange, tag: a.tag, [field]: value
        })
        updateItemInCache(item => item.id === id, item => ({ ...item, [field]: value }))
    }

    const headers = [
        { label: 'Company', sortKey: 'name' },
        { label: 'Phone', sortKey: 'phone' },
        { label: 'Industry', sortKey: 'industry' },
        { label: 'Tag', sortKey: 'tag' },
        'Open Deals',
        'Actions',
    ]

    const pageIds = accounts.map(a => a.id)
    const activeSelectedIds = selectedIds.filter(id => pageIds.includes(id))
    const allSelected = pageIds.length > 0 && pageIds.every(id => activeSelectedIds.includes(id))
    const toggleSelectAll = (checked) => setSelectedIds(checked ? pageIds : [])
    const toggleRowSelect = (id) => setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

    const handleExportCsv = async () => {
        setExportingCsv(true)
        try {
            await downloadAuthenticatedCsv('/api/accounts/export', { search, sort }, 'accounts.csv')
        } finally {
            setExportingCsv(false)
        }
    }

    const handleBulkDelete = async () => {
        const ok = await confirm({
            title: `Delete ${activeSelectedIds.length} Accounts?`,
            message: 'Are you sure you want to delete the selected accounts? This action cannot be undone.',
            confirmText: 'Delete Selected',
        })
        if (!ok) return
        setBulkBusy(true)
        try {
            await api.delete('/api/accounts/bulk', { data: { ids: activeSelectedIds } })
            setSelectedIds([])
            reloadCurrentPage()
        } finally {
            setBulkBusy(false)
        }
    }

    const handleBulkAssign = async (ownerId) => {
        setBulkBusy(true)
        try {
            await api.post('/api/accounts/bulk/assign', { ids: activeSelectedIds, ownerId })
            setSelectedIds([])
            reloadCurrentPage()
        } finally {
            setBulkBusy(false)
        }
    }

    const handleBulkTag = async (tag) => {
        setBulkBusy(true)
        try {
            await api.patch('/api/accounts/bulk/tag', { ids: activeSelectedIds, tag })
            setSelectedIds([])
            reloadCurrentPage()
        } finally {
            setBulkBusy(false)
        }
    }

    return (
        <div>
            <TopBar />
            <main className="p-4 md:p-8">

                {/* ── Ultra-Premium Hero Banner ──────────────────── */}
                <PageHeroBanner
                    icon="business"
                    title="Accounts"
                    subtitle={loading ? 'Loading company accounts...' : `Total Accounts — ${totalElements} active client companies`}
                    actions={
                        <>
                            <SearchInput value={search} onChange={setSearch} placeholder="Search accounts..." />
                            <button
                                type="button"
                                onClick={handleExportCsv}
                                disabled={exportingCsv}
                                className="crm-btn-ghost whitespace-nowrap shrink-0"
                                title="Export filtered accounts to CSV"
                            >
                                <AppIcon name="download" className="text-[18px]" />
                                {exportingCsv ? 'Exporting...' : 'Export CSV'}
                            </button>
                            {can.ACCOUNTS_CREATE && (
                                <button onClick={handleOpenModal}
                                    className="crm-btn-primary whitespace-nowrap shrink-0 w-full sm:w-auto">
                                    <AppIcon name="add" className="text-[18px]" />
                                    Add Account
                                </button>
                            )}
                        </>
                    }
                />

                <SavedViewsBar
                    entityType="ACCOUNT"
                    currentFilters={{ search }}
                    currentSort={sort}
                    onApplyView={(view) => {
                        setSearch(view.filtersJson?.search || '')
                        setSort(Array.isArray(view.sortJson) ? view.sortJson : [])
                    }}
                    onResetView={() => {
                        setSearch('')
                        setSort([])
                    }}
                />

                {/* -- Table ------------------------------------- */}
                <TableShell
                    headers={headers}
                    colWidths={['25%', '13%', '17%', '13%', '12%', '20%']}
                    sort={sort}
                    onSort={toggleSort}
                    selectable={can.ACCOUNTS_DELETE || can.ACCOUNTS_EDIT}
                    allSelected={allSelected}
                    onToggleAll={toggleSelectAll}
                    footer={<Pagination page={page} totalPages={totalPages} totalElements={totalElements} pageSize={PAGE_SIZE} onPage={goToPage} />}
                >
                    {loading ? (
                        <tbody>
                            {Array.from({ length: 8 }).map((_, i) => (
                                <tr key={i} style={{ borderBottom: `1px solid ${T.borderSubtle}` }}>
                                    {(can.ACCOUNTS_DELETE || can.ACCOUNTS_EDIT) && <td className="pl-5 pr-2 py-4"><Skeleton width={16} height={16} /></td>}
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            <Skeleton circle width={40} height={40} />
                                            <Skeleton height={14} width={120} borderRadius={6} />
                                        </div>
                                    </td>
                                    {[90, 80, 60, 80, 100].map((w, j) => (
                                        <td key={j} className="px-6 py-4">
                                            <Skeleton height={14} width={w} borderRadius={6} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    ) : accounts.length === 0 ? (
                        <tbody>
                            <EmptyTableRow colSpan={headers.length + ((can.ACCOUNTS_DELETE || can.ACCOUNTS_EDIT) ? 1 : 0)} icon="business" title="No accounts yet" />
                        </tbody>
                    ) : (
                        <tbody>
                            {accounts.map((a, i) => {
                                const tag = TAG_COLORS[a.tag] || { bg: T.surfaceRaised, color: T.textSecondary }
                                const rowBg = ROW_COLORS[i % ROW_COLORS.length]
                                const colWidths = ['25%', '13%', '17%', '13%', '12%', '20%']
                                return (
                                    <tr key={a.id} className="group transition-all duration-150"
                                        style={{ borderBottom: `1px solid ${T.borderSubtle}`, background: rowBg }}
                                        onMouseEnter={(e) => {
                                            e.currentTarget.style.background = T.surfaceHigh
                                            e.currentTarget.style.transform = 'translateX(2px)'
                                        }}
                                        onMouseLeave={(e) => {
                                            e.currentTarget.style.background = rowBg
                                            e.currentTarget.style.transform = 'none'
                                        }}>

                                    {(can.ACCOUNTS_DELETE || can.ACCOUNTS_EDIT) && (
                                        <td className="pl-5 pr-2 py-4 w-10" onClick={e => e.stopPropagation()}>
                                            <input
                                                type="checkbox"
                                                checked={selectedIds.includes(a.id)}
                                                onChange={() => toggleRowSelect(a.id)}
                                                className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
                                            />
                                        </td>
                                    )}

                                    {/* Company name + avatar */}
                                    <td className="px-6 py-4" style={{ width: colWidths[0] }}>
                                        <div className="flex items-center gap-3">
                                            <EntityAvatar label={a.name} rounded="xl" variant="primary" />
                                            <div>
                                                <span className="text-sm font-bold cursor-pointer hover:underline"
                                                    style={{ color: T.primaryText }}
                                                    onClick={() => navigate(`/accounts/${a.id}`)}>
                                                    {a.name}
                                                </span>
                                                {a.industry && (
                                                    <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>{a.industry}</p>
                                                )}
                                                {(a.creditLimit != null || a.closingBalance != null) && (
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold mt-1 text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
                                                        <AppIcon name="credit_card" className="text-[11px]" />
                                                        Bal: ₹{Number(a.closingBalance || 0).toLocaleString('en-IN')}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </td>

                                    {/* Phone */}
                                    <td className="px-6 py-4 text-sm" style={{ color: T.textSecondary, width: colWidths[1] }}>
                                        {a.phone || <span style={{ color: T.textMuted, opacity: 0.6, fontSize: '11px', fontStyle: 'italic' }}>No data</span>}
                                    </td>

                                    {/* Industry */}
                                    <td className="px-6 py-4 text-sm" style={{ color: T.textSecondary, width: colWidths[2] }}>
                                        {a.industry || <span style={{ color: T.textMuted, opacity: 0.6, fontSize: '11px', fontStyle: 'italic' }}>No data</span>}
                                    </td>

                                    {/* Tag */}
                                    <td className="px-6 py-4" style={{ width: colWidths[3] }}>
                                        {a.tag ? (
                                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                                                style={{ background: tag.bg, color: tag.color }}>
                                                {a.tag}
                                            </span>
                                        ) : <span style={{ color: T.textMuted, opacity: 0.6, fontSize: '11px', fontStyle: 'italic' }}>No data</span>}
                                    </td>

                                    {/* Open Deals */}
                                    <td className="px-6 py-4" style={{ width: colWidths[4] }}>
                                        <span className="text-sm font-bold block" style={{ color: T.primaryText }}>
                                            ₹{(a.openDealAmount ?? 0).toLocaleString()}
                                        </span>
                                        <p className="text-[11px]" style={{ color: T.textMuted }}>
                                            {a.openDealCount ?? 0} deals
                                        </p>
                                    </td>

                                    {/* Actions */}
                                    <td className="px-6 py-4" style={{ width: colWidths[5] }}>
                                        <div className="flex flex-wrap items-center justify-start gap-1.5">
                                            <button onClick={() => navigate(`/accounts/${a.id}`)}
                                                className="px-2 py-1 text-xs font-semibold rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400 hover:bg-blue-500/20 hover:text-blue-300 transition-colors">
                                                View
                                            </button>
                                            {can.ACCOUNTS_EDIT && (
                                                <button onClick={(e) => handleEdit(a, e)}
                                                    className="px-2 py-1 text-xs font-semibold rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300 transition-colors">
                                                    Edit
                                                </button>
                                            )}
                                            {can.ACCOUNTS_DELETE && (
                                                <button onClick={(e) => remove(a.id, e)}
                                                    className="px-2 py-1 text-xs font-semibold rounded-md bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 hover:text-red-300 transition-colors">
                                                    Delete
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            )
                            })}
                        </tbody>
                    )}
                </TableShell>
                <BulkActionBar
                    selectedCount={activeSelectedIds.length}
                    onClear={() => setSelectedIds([])}
                    canDelete={can.ACCOUNTS_DELETE}
                    onDelete={handleBulkDelete}
                    users={can.ACCOUNTS_EDIT ? teamUsers : []}
                    onAssign={can.ACCOUNTS_EDIT ? handleBulkAssign : undefined}
                    statusOptions={can.ACCOUNTS_EDIT ? TAGS : []}
                    statusLabel="Set Tag"
                    onStatusChange={can.ACCOUNTS_EDIT ? handleBulkTag : undefined}
                    busy={bulkBusy}
                />
            </main>

            {/* -- Slide Form --------------------------------- */}
            {(can.ACCOUNTS_CREATE || can.ACCOUNTS_EDIT) && (
                <AccountFormSlide
                    open={open}
                    onClose={() => { setOpen(false); setEditingItem(null) }}
                    initialData={editingItem}
                    onSaved={handleAccountSaved}
                    onViewDuplicate={(match) => navigate(`/accounts/${match.id}`)}
                />
            )}
        </div>
    )
}
