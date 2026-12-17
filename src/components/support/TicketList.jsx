import { useRef, useEffect, useState, useMemo } from 'react'
import { T } from '../../constants/theme'
import { IconPlus, IconTicket, IconSearch } from '@tabler/icons-react'
import TicketCard from './TicketCard'
import { STATUS_STYLES, PRIORITY_STYLES, CATEGORY_ICONS } from './supportConstants'
import CustomSelect from '../ui/CustomSelect'

function TicketStats({ tickets }) {
    const counts = tickets.reduce((acc, t) => {
        acc[t.status] = (acc[t.status] || 0) + 1
        return acc
    }, {})
    const stats = [
        { key: 'OPEN', label: 'Open' },
        { key: 'IN_PROGRESS', label: 'In Progress' },
        { key: 'RESOLVED', label: 'Resolved' },
        { key: 'CLOSED', label: 'Closed' },
    ]
    return (
        <div className="flex items-center gap-3 flex-wrap">
            {stats.map(({ key, label }) => {
                const s = STATUS_STYLES[key]
                const count = counts[key] || 0
                if (count === 0) return null
                return (
                    <div key={key}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold"
                        style={{ background: s.bg, color: s.color, border: `1px solid ${s.color}20` }}>
                        <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />
                        {count} {label}
                    </div>
                )
            })}
        </div>
    )
}

export default function TicketList({
    tickets, loading, title, emptyMsg, isAdmin,
    onStatusChange, statusUpdating, onSubmit, highlightTicketId
}) {
    const highlightRef = useRef(null)
    const [search, setSearch] = useState('')
    const [statusFilter, setStatusFilter] = useState('ALL')
    const [priorityFilter, setPriorityFilter] = useState('ALL')
    const [categoryFilter, setCategoryFilter] = useState('ALL')

    const filteredTickets = useMemo(() => {
        return (tickets || []).filter((t) => {
            if (statusFilter !== 'ALL' && t.status !== statusFilter) return false
            if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false
            if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false
            if (search.trim()) {
                const q = search.toLowerCase()
                const hit =
                    (t.subject || '').toLowerCase().includes(q) ||
                    (t.description || '').toLowerCase().includes(q) ||
                    String(t.id).includes(q)
                if (!hit) return false
            }
            return true
        })
    }, [tickets, statusFilter, priorityFilter, categoryFilter, search])

    useEffect(() => {
        if (highlightTicketId && highlightRef.current) {
            setTimeout(() => {
                highlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }, 300)
        }
    }, [highlightTicketId, tickets])

    return (
        <div>
            {/* Compact Header + Filters */}
            <div className="flex flex-col gap-3 mb-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 flex-wrap">
                        <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>{title}</h3>
                        {!loading && tickets.length > 0 && <TicketStats tickets={tickets} />}
                    </div>
                    <button onClick={onSubmit} className="crm-btn-primary flex items-center gap-1.5 text-xs px-3.5 py-2 shrink-0">
                        <IconPlus size={14} /> New Ticket
                    </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 p-2.5 rounded-xl border"
                    style={{ background: T.surface, borderColor: T.border }}>
                    <div className="relative">
                        <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.textMuted }} />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search ticket subject or #id..."
                            className="w-full pl-8 pr-3 py-2 rounded-lg border text-xs outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>
                    <CustomSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                        <option value="ALL">All Statuses</option>
                        <option value="OPEN">Open</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="RESOLVED">Resolved</option>
                        <option value="CLOSED">Closed</option>
                    </CustomSelect>
                    <CustomSelect value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                        <option value="ALL">All Priorities</option>
                        {Object.entries(PRIORITY_STYLES).map(([id, meta]) => (
                            <option key={id} value={id}>{meta.label}</option>
                        ))}
                    </CustomSelect>
                    <CustomSelect value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                        <option value="ALL">All Categories</option>
                        {Object.keys(CATEGORY_ICONS).map((c) => (
                            <option key={c} value={c}>{c.replace('_', ' ')}</option>
                        ))}
                    </CustomSelect>
                </div>
            </div>

            {loading ? (
                <div className="flex flex-col gap-3">
                    {[1, 2, 3].map(i => (
                        <div key={i} className="rounded-2xl overflow-hidden"
                            style={{ border: `1px solid ${T.border}`, background: T.surface }}>
                            <div className="h-1 w-full" style={{ background: T.borderSubtle }} />
                            <div className="p-5 flex items-start gap-4">
                                <div className="w-11 h-11 rounded-xl shrink-0 animate-pulse" style={{ background: T.surfaceHigh }} />
                                <div className="flex-1 flex flex-col gap-2">
                                    <div className="h-3.5 rounded-lg animate-pulse" style={{ background: T.surfaceHigh, width: '55%' }} />
                                    <div className="h-3 rounded-lg animate-pulse" style={{ background: T.surfaceHigh, width: '80%' }} />
                                    <div className="flex gap-2 mt-1">
                                        {[60, 55, 80].map(w => (
                                            <div key={w} className="h-5 rounded-full animate-pulse" style={{ background: T.surfaceHigh, width: w }} />
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            ) : filteredTickets.length === 0 ? (
                <div className="rounded-2xl p-10 flex flex-col items-center gap-3 text-center"
                    style={{ background: T.surface, border: `1.5px dashed ${T.border}` }}>
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center"
                        style={{ background: T.surfaceHigh }}>
                        <IconTicket size={22} style={{ color: T.textMuted }} />
                    </div>
                    <div>
                        <p className="text-sm font-bold" style={{ color: T.textPrimary }}>
                            {tickets.length === 0 ? 'No tickets yet' : 'No matching tickets'}
                        </p>
                        <p className="text-xs mt-1 max-w-xs" style={{ color: T.textMuted }}>
                            {tickets.length === 0 ? emptyMsg : 'Try adjusting your search or filter selections.'}
                        </p>
                    </div>
                    {tickets.length === 0 && (
                        <button onClick={onSubmit} className="crm-btn-primary flex items-center gap-2 text-xs px-4 py-2">
                            <IconPlus size={14} /> New Ticket
                        </button>
                    )}
                </div>
            ) : (
                <div className="flex flex-col gap-2.5">
                    {filteredTickets.map(ticket => {
                        const isHighlighted = ticket.id === highlightTicketId
                        return (
                            <div
                                key={ticket.id}
                                ref={isHighlighted ? highlightRef : null}
                                style={{
                                    borderRadius: 14,
                                    outline: isHighlighted ? `2px solid ${T.primary}` : '2px solid transparent',
                                    outlineOffset: 2,
                                    transition: 'outline 0.3s ease',
                                    animation: isHighlighted ? 'ticketHighlight 2s ease 0.3s' : 'none',
                                }}>
                                <style>{`
                                    @keyframes ticketHighlight {
                                        0%   { box-shadow: 0 0 0 0 ${T.primary}40; }
                                        40%  { box-shadow: 0 0 0 8px ${T.primary}20; }
                                        100% { box-shadow: 0 0 0 0 ${T.primary}00; }
                                    }
                                `}</style>
                                <TicketCard
                                    ticket={ticket}
                                    isAdmin={isAdmin}
                                    onStatusChange={onStatusChange}
                                    statusUpdating={statusUpdating}
                                />
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}