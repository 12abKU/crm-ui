import { useEffect, useState, useCallback, useRef } from 'react'
import { IconMail, IconRefresh, IconSearch, IconCheck, IconBuilding, IconUsers, IconNote } from '@tabler/icons-react'
import { T } from '../../constants/theme'
import api from '../../api'

const STATUS_FILTERS = ['ALL', 'NEW', 'CONTACTED', 'QUALIFIED', 'CLOSED']

const STATUS_BADGE = {
    NEW: { bg: 'rgba(37,99,235,0.12)', color: '#2563EB', label: 'New' },
    CONTACTED: { bg: 'rgba(217,119,6,0.14)', color: '#D97706', label: 'Contacted' },
    QUALIFIED: { bg: 'rgba(16,185,129,0.12)', color: '#059669', label: 'Qualified' },
    CLOSED: { bg: 'rgba(100,116,139,0.14)', color: '#64748B', label: 'Closed' },
}

const PLAN_BADGE = {
    ENTERPRISE: { bg: 'rgba(15,23,42,0.10)', color: '#0F172A' },
    PRO: { bg: 'rgba(234,88,12,0.12)', color: '#EA580C' },
    FREE: { bg: 'rgba(16,185,129,0.12)', color: '#059669' },
    ON_PREMISE: { bg: 'rgba(124,58,237,0.12)', color: '#7C3AED' },
    GENERAL: { bg: 'rgba(37,99,235,0.10)', color: '#2563EB' },
    DEMO: { bg: 'rgba(37,99,235,0.10)', color: '#2563EB' },
}

function formatStamp(value) {
    if (!value) return 'Just now'
    const dt = new Date(value)
    if (Number.isNaN(dt.getTime())) return String(value)
    return dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export default function PlatformInquiriesPanel() {
    const [items, setItems] = useState([])
    const [counts, setCounts] = useState({ all: 0, NEW: 0, CONTACTED: 0, QUALIFIED: 0, CLOSED: 0 })
    const [statusFilter, setStatusFilter] = useState('ALL')
    const [searchQ, setSearchQ] = useState('')
    const [loading, setLoading] = useState(true)
    const [savingId, setSavingId] = useState(null)
    const [noteDrafts, setNoteDrafts] = useState({})
    const [error, setError] = useState('')
    const queryRef = useRef('')

    const fetchInquiries = useCallback(async (nextStatus, nextQ) => {
        try {
            const params = new URLSearchParams({ status: nextStatus, page: '0', size: '30' })
            if ((nextQ || '').trim()) params.set('q', nextQ.trim())
            const res = await api.get(`/api/platform/inquiries?${params.toString()}`)
            const data = res.data || {}
            const rows = data.items || []
            setItems(rows)
            if (data.counts) setCounts(data.counts)
            setError('')
            setNoteDrafts((prev) => {
                const merged = { ...prev }
                rows.forEach((r) => {
                    if (merged[r.id] === undefined) merged[r.id] = r.adminNotes || ''
                })
                return merged
            })
        } catch (err) {
            setError(err?.response?.data?.message || 'Unable to load landing contact inquiries.')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        let active = true
        ;(async () => {
            if (!active) return
            await fetchInquiries(statusFilter, queryRef.current)
        })()
        return () => { active = false }
    }, [statusFilter, fetchInquiries])

    const handleSearchSubmit = () => {
        setLoading(true)
        fetchInquiries(statusFilter, searchQ)
    }

    const handleUpdate = async (id, patch) => {
        setSavingId(id)
        try {
            const res = await api.patch(`/api/platform/inquiries/${id}`, patch)
            const updated = res.data
            setItems((prev) => prev.map((it) => (it.id === id ? updated : it)))
            await fetchInquiries(statusFilter, queryRef.current)
        } catch (err) {
            setError(err?.response?.data?.message || 'Could not update inquiry.')
        } finally {
            setSavingId(null)
        }
    }

    return (
        <section
            className="mb-6 rounded-2xl border overflow-hidden"
            style={{ background: T.surface, borderColor: T.border }}
        >
            <div className="p-4 sm:p-5 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-3" style={{ borderColor: T.border }}>
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <IconMail size={17} style={{ color: T.primary }} />
                        <h3 className="text-sm font-black uppercase tracking-wider m-0" style={{ color: T.textPrimary }}>
                            Landing Contact &amp; Demo Inquiries
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold"
                            style={{ background: counts.NEW > 0 ? 'rgba(234,88,12,0.14)' : T.primaryDim, color: counts.NEW > 0 ? '#EA580C' : T.primary }}>
                            {counts.NEW || 0} New · {counts.all || 0} Total
                        </span>
                    </div>
                    <p className="text-xs mt-1 mb-0" style={{ color: T.textMuted }}>
                        Submissions from your landing page Contact Sales &amp; inline inquiry forms arrive here directly.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.textMuted }} />
                        <input
                            type="search"
                            value={searchQ}
                            onChange={(e) => {
                                queryRef.current = e.target.value
                                setSearchQ(e.target.value)
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleSearchSubmit() }}
                            placeholder="Filter name, email, company..."
                            className="pl-8 pr-3 py-1.5 rounded-xl text-xs border outline-none"
                            style={{ background: T.bg, borderColor: T.border, color: T.textPrimary, minWidth: 205 }}
                        />
                    </div>
                    <button
                        type="button"
                        onClick={handleSearchSubmit}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center gap-1.5"
                        style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
                    >
                        <IconRefresh size={14} /> Refresh
                    </button>
                </div>
            </div>

            <div className="px-4 sm:px-5 pt-3 pb-2 flex flex-wrap gap-1.5 border-b" style={{ borderColor: T.border, background: T.bg }}>
                {STATUS_FILTERS.map((st) => {
                    const active = statusFilter === st
                    const cnt = st === 'ALL' ? counts.all : (counts[st] || 0)
                    return (
                        <button
                            key={st}
                            type="button"
                            onClick={() => {
                                setLoading(true)
                                setStatusFilter(st)
                            }}
                            className="px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors"
                            style={{
                                background: active ? T.primary : T.surface,
                                color: active ? '#FFFFFF' : T.textSecondary,
                                border: `1px solid ${active ? T.primary : T.border}`,
                            }}
                        >
                            {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()} ({cnt})
                        </button>
                    )
                })}
            </div>

            <div className="p-4 sm:p-5">
                {error && (
                    <p className="text-xs font-semibold mb-3" style={{ color: '#EF4444' }}>{error}</p>
                )}

                {loading ? (
                    <p className="text-xs py-6 text-center m-0" style={{ color: T.textMuted }}>
                        Loading landing inquiries...
                    </p>
                ) : items.length === 0 ? (
                    <p className="text-xs py-6 text-center m-0" style={{ color: T.textMuted }}>
                        No landing inquiries match this filter yet. Submissions from /contact or #contact will appear here right away.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {items.map((inq) => {
                            const stStyle = STATUS_BADGE[inq.status] || STATUS_BADGE.NEW
                            const plStyle = PLAN_BADGE[inq.interestedPlan] || PLAN_BADGE.GENERAL
                            const isBusy = savingId === inq.id
                            return (
                                <div
                                    key={inq.id}
                                    className="rounded-xl p-4 border flex flex-col gap-3"
                                    style={{ background: T.bg, borderColor: T.border }}
                                >
                                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-bold" style={{ color: T.textPrimary }}>
                                                    {inq.name}
                                                </span>
                                                <a
                                                    href={`mailto:${inq.email}`}
                                                    className="text-xs font-semibold no-underline"
                                                    style={{ color: T.primary }}
                                                >
                                                    {inq.email}
                                                </a>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase"
                                                    style={{ background: plStyle.bg, color: plStyle.color }}>
                                                    Plan: {inq.interestedPlan || 'GENERAL'}
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase"
                                                    style={{ background: stStyle.bg, color: stStyle.color }}>
                                                    {stStyle.label}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: T.textMuted }}>
                                                {inq.company && (
                                                    <span className="inline-flex items-center gap-1 font-semibold">
                                                        <IconBuilding size={12} /> {inq.company}
                                                    </span>
                                                )}
                                                {inq.teamSize && (
                                                    <span className="inline-flex items-center gap-1">
                                                        <IconUsers size={12} /> {inq.teamSize} seats
                                                    </span>
                                                )}
                                                <span>{formatStamp(inq.createdAt)}</span>
                                                <span>· Source: {inq.source}</span>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                            {['NEW', 'CONTACTED', 'QUALIFIED', 'CLOSED'].map((st) => (
                                                <button
                                                    key={st}
                                                    type="button"
                                                    disabled={isBusy || inq.status === st}
                                                    onClick={() => handleUpdate(inq.id, { status: st })}
                                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45"
                                                    style={{
                                                        background: inq.status === st ? T.primary : T.surface,
                                                        color: inq.status === st ? '#FFFFFF' : T.textSecondary,
                                                        border: `1px solid ${inq.status === st ? T.primary : T.border}`,
                                                    }}
                                                >
                                                    {st.charAt(0) + st.slice(1).toLowerCase()}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <p className="text-xs leading-relaxed m-0 px-3 py-2.5 rounded-lg border"
                                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                                        {inq.message}
                                    </p>

                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                        <div className="relative flex-1">
                                            <IconNote size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.textMuted }} />
                                            <input
                                                type="text"
                                                value={noteDrafts[inq.id] ?? ''}
                                                onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [inq.id]: e.target.value }))}
                                                placeholder="Add internal platform note..."
                                                className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs border outline-none"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => handleUpdate(inq.id, { adminNotes: noteDrafts[inq.id] ?? '' })}
                                            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1"
                                            style={{ background: 'rgba(16,185,129,0.12)', color: '#059669', border: '1px solid rgba(16,185,129,0.28)' }}
                                        >
                                            <IconCheck size={13} /> Save Note
                                        </button>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>
        </section>
    )
}
