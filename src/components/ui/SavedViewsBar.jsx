import { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import api from '../../api'
import { T } from '../../constants/theme'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import { useDialog } from '../../contexts/DialogContext'
import AppIcon from './AppIcon'

export default function SavedViewsBar({
    entityType,
    currentFilters = {},
    currentSort = [],
    onApplyView,
    onResetView,
}) {
    const { confirm } = useDialog()
    const [views, setViews] = useState([])
    const [activeViewId, setActiveViewId] = useState(null)
    const [savingOpen, setSavingOpen] = useState(false)
    const [viewName, setViewName] = useState('')
    const [shared, setShared] = useState(false)
    const [saving, setSaving] = useState(false)
    const role = useSelector(state => state.auth.role)
    const entitlements = useSelector(state => state.auth.entitlements)
    const userId = useSelector(state => state.auth.user?.id || state.auth.userId)
    const isAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN' || role === 'SUPER_ADMIN'
    const savedViewsLocked = !isFeatureUnlockedStrict(entitlements, 'savedViews', role)

    useEffect(() => {
        if (savedViewsLocked) {
            setViews([])
            return
        }
        let mounted = true
        api.get(`/api/saved-views?entityType=${entityType}`, { suppressErrorToast: true })
            .then(res => {
                if (mounted) setViews(Array.isArray(res.data) ? res.data : [])
            })
            .catch(() => {})
        return () => { mounted = false }
    }, [entityType, savedViewsLocked])

    const handleSave = async (e) => {
        e.preventDefault()
        if (!viewName.trim()) return
        setSaving(true)
        try {
            const res = await api.post('/api/saved-views', {
                entityType,
                name: viewName.trim(),
                filtersJson: currentFilters,
                sortJson: currentSort,
                shared: isAdmin && shared,
            })
            setViews(prev => [res.data, ...prev])
            setActiveViewId(res.data.id)
            setViewName('')
            setShared(false)
            setSavingOpen(false)
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async (e, id) => {
        e.stopPropagation()
        const target = views.find(v => v.id === id)
        const ok = await confirm({
            title: 'Delete Saved View?',
            message: `Delete the saved view "${target?.name || 'this view'}"? This action cannot be undone.`,
            confirmText: 'Delete',
        })
        if (!ok) return
        await api.delete(`/api/saved-views/${id}`)
        setViews(prev => prev.filter(v => v.id !== id))
        if (activeViewId === id) {
            setActiveViewId(null)
            onResetView?.()
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1 mr-1" style={{ color: T.textMuted }}>
                <AppIcon name="bookmarks" className="text-[14px]" />
                Views:
            </span>

            <button
                type="button"
                onClick={() => {
                    setActiveViewId(null)
                    onResetView?.()
                }}
                className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer"
                style={{
                    background: activeViewId === null ? T.primary : T.surface,
                    color: activeViewId === null ? '#FFFFFF' : T.textSecondary,
                    borderColor: activeViewId === null ? T.primary : T.border,
                }}
            >
                All
            </button>

            {views.map(v => {
                const active = activeViewId === v.id
                const canDelete = isAdmin || String(v.createdByUserId) === String(userId)
                return (
                    <div
                        key={v.id}
                        onClick={() => {
                            setActiveViewId(v.id)
                            onApplyView?.(v)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-all"
                        style={{
                            background: active ? T.primaryFaint : T.surface,
                            color: active ? T.primaryText : T.textSecondary,
                            borderColor: active ? T.primary : T.border,
                        }}
                    >
                        {v.shared && (
                            <AppIcon name="group" className="text-[13px]" title="Shared team view" />
                        )}
                        <span>{v.name}</span>
                        {canDelete && (
                            <button
                                type="button"
                                onClick={(e) => handleDelete(e, v.id)}
                                className="hover:text-red-500 inline-flex items-center cursor-pointer"
                                title="Delete view"
                            >
                                <AppIcon name="close" className="text-[13px]" />
                            </button>
                        )}
                    </div>
                )
            })}

            {!savingOpen ? (
                <button
                    type="button"
                    onClick={() => {
                        if (savedViewsLocked) {
                            const meta = resolveFeatureMeta(entitlements, 'savedViews', 'Saved Views & Filters')
                            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                            return
                        }
                        setSavingOpen(true)
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border border-dashed cursor-pointer hover:opacity-80"
                    style={{ borderColor: savedViewsLocked ? T.border : T.primary, color: savedViewsLocked ? T.textMuted : T.primaryText, background: 'transparent' }}
                >
                    <AppIcon name={savedViewsLocked ? 'lock' : 'add'} className="text-[14px]" />
                    Save View
                    {savedViewsLocked && (
                        <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase" style={{ background: T.warningDim, color: T.warning }}>
                            PRO
                        </span>
                    )}
                </button>
            ) : (
                <form onSubmit={handleSave} className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                    <input
                        type="text"
                        value={viewName}
                        onChange={e => setViewName(e.target.value)}
                        placeholder="View name..."
                        autoFocus
                        className="text-xs px-2 py-1 rounded-lg border outline-none"
                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                    />
                    {isAdmin && (
                        <label className="inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer" style={{ color: T.textSecondary }}>
                            <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} className="accent-indigo-600" />
                            Share with team
                        </label>
                    )}
                    <button
                        type="submit"
                        disabled={!viewName.trim() || saving}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40"
                        style={{ background: T.primary, color: '#FFFFFF' }}
                    >
                        {saving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setSavingOpen(false); setViewName('') }}
                        className="text-xs px-1.5 py-1 cursor-pointer"
                        style={{ color: T.textMuted }}
                    >
                        Cancel
                    </button>
                </form>
            )}
        </div>
    )
}
