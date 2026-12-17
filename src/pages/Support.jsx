import { useState, useEffect } from 'react'
import { useSelector } from 'react-redux'
import TopBar from '../components/TopBar'
import api from '../api'
import { EMPTY_FORM } from '../components/support/supportConstants'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import SupportTabs from '../components/support/SupportTabs'
import FaqTab from '../components/support/FaqTab'
import SubmitTicketTab from '../components/support/SubmitTicketTab'
import TicketList from '../components/support/TicketList'
import ContactTab from '../components/support/ContactTab'
import { useLocation } from 'react-router-dom'
import AppIcon from '../components/ui/AppIcon'

export default function Support() {
    const location = useLocation()
    const role = useSelector(s => s.auth.role)
    const name = useSelector(s => s.auth.name)
    const email = useSelector(s => s.auth.email)
    const companyName = useSelector(s => s.auth.companyName)
    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'COMPANY_SUPER_ADMIN'
    const openTicketId = location.state?.openTicketId ?? null


    const [tab, setTab] = useState('faq')
    const [faq, setFaq] = useState([])
    const [faqSearch, setFaqSearch] = useState('')
    const [openFaq, setOpenFaq] = useState(null)
    const [myTickets, setMyTickets] = useState([])
    const [companyTickets, setCompanyTickets] = useState([])
    const [ticketsLoading, setTicketsLoading] = useState(false)
    const [badge, setBadge] = useState({})
    const [form, setForm] = useState(EMPTY_FORM)
    const [submitting, setSubmitting] = useState(false)
    const [submitSuccess, setSubmitSuccess] = useState(false)
    const [submitError, setSubmitError] = useState('')
    const [statusUpdating, setStatusUpdating] = useState(null)
    const [submitModalOpen, setSubmitModalOpen] = useState(false)

    useEffect(() => {
        api.get('/api/support/faq').then(r => setFaq(r.data)).catch(() => { })
        api.get('/api/support/badge').then(r => setBadge(r.data)).catch(() => { })
    }, [])

    useEffect(() => {
        if (tab === 'tickets' || tab === 'team_tickets') loadTickets()
    }, [tab])


    useEffect(() => {
        if (openTicketId) {
            // Switch to the tickets tab and scroll to the specific ticket
            setTab('tickets')
        }
    }, [openTicketId])


    const loadTickets = async () => {
        setTicketsLoading(true)
        try {
            const mine = await api.get('/api/support/tickets/mine')
            setMyTickets(mine.data)
            if (isAdmin) {
                const comp = await api.get('/api/support/tickets/company')
                setCompanyTickets(comp.data)
            }
        } catch { }
        finally { setTicketsLoading(false) }
    }

    const submitTicket = async (e) => {
        e.preventDefault()
        if (!form.subject || !form.description || !form.category) {
            setSubmitError('Please fill in all required fields.')
            return
        }
        setSubmitting(true)
        setSubmitError('')
        try {
            await api.post('/api/support/tickets', {
                subject: form.subject, description: form.description,
                category: form.category, priority: form.priority,
            })
            setSubmitSuccess(true)
            setForm(EMPTY_FORM)
            setSubmitModalOpen(false)
            setTab('tickets')
            loadTickets()
            api.get('/api/support/badge').then(r => setBadge(r.data)).catch(() => { })
        } catch (err) {
            setSubmitError(err?.userMessage || 'Failed to submit ticket. Please try again.')
        } finally { setSubmitting(false) }
    }

    const updateTicketStatus = async (ticketId, status) => {
        setStatusUpdating(ticketId)
        try {
            await api.patch(`/api/support/tickets/${ticketId}/status`, { status })
            loadTickets()
            api.get('/api/support/badge').then(r => setBadge(r.data)).catch(() => { })
        } catch { }
        finally { setStatusUpdating(null) }
    }

    const goToSubmit = (subject = '') => {
        setSubmitError('')
        setSubmitSuccess(false)
        if (subject) setForm(f => ({ ...f, subject }))
        setSubmitModalOpen(true)
    }

    return (
        <div>
            <TopBar />
            <main className="p-4 sm:p-8">
                <PageHeroBanner
                    icon="contact_support"
                    title="Support & Resource Center"
                    subtitle="Knowledge base, system documentation, and 24/7 technical ticketing support"
                    badge={companyName}
                    stats={[
                        { label: 'My Open Tickets', value: `${badge?.myOpenTickets ?? 0}`, icon: 'confirmation_number', color: '#38BDF8' },
                    ]}
                />
                <SupportTabs tab={tab} setTab={setTab} badge={badge} isAdmin={isAdmin} />

                {tab === 'faq' && (
                    <>
                        <div className="mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                            {[
                                {
                                    icon: 'play_circle',
                                    title: 'Workspace Setup & Pipeline Tour',
                                    desc: '5-step onboarding checklist, sample data sandbox toggle, and Kanban stages.',
                                    href: '/landing/help',
                                },
                                {
                                    icon: 'table_view',
                                    title: 'Bulk Actions, Multi-Sort & Saved Views',
                                    desc: 'Shift+Click table headers, save reusable filter presets, and export CSV lists.',
                                    href: '/landing/help',
                                },
                                {
                                    icon: 'webhook',
                                    title: 'API Docs, Webhooks & Web-Forms',
                                    desc: 'Embed lead forms, configure signed webhooks, or inspect interactive Swagger docs.',
                                    href: '/swagger-ui.html',
                                },
                            ].map(card => (
                                <a
                                    key={card.title}
                                    href={card.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-4 rounded-2xl border flex items-start gap-3 hover:scale-[1.01] transition-transform no-underline"
                                    style={{ background: 'var(--crm-surface, #fff)', borderColor: 'rgba(148,163,184,0.25)' }}
                                >
                                    <AppIcon name={card.icon} className="text-[24px] text-indigo-500 shrink-0" />
                                    <div>
                                        <h4 className="text-xs font-black text-slate-900 dark:text-white mb-1">{card.title}</h4>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{card.desc}</p>
                                    </div>
                                </a>
                            ))}
                        </div>
                        <FaqTab
                            faq={faq} faqSearch={faqSearch} setFaqSearch={setFaqSearch}
                            openFaq={openFaq} setOpenFaq={setOpenFaq}
                            onSubmitTicket={goToSubmit}
                        />
                    </>
                )}

                {tab === 'tickets' && (
                    <TicketList
                        tickets={myTickets} loading={ticketsLoading}
                        title="My Tickets" emptyMsg="You haven't submitted any tickets yet."
                        isAdmin={false} onStatusChange={null}
                        statusUpdating={statusUpdating} onSubmit={() => goToSubmit()}
                        highlightTicketId={openTicketId}   // ← ADD THIS

                    />
                )}

                {tab === 'team_tickets' && isAdmin && (
                    <TicketList
                        tickets={companyTickets} loading={ticketsLoading}
                        title={`All Company Tickets · ${badge.companyOpenTickets ?? 0} open`}
                        emptyMsg="No tickets submitted by your team yet."
                        isAdmin={true} onStatusChange={role === 'SUPER_ADMIN' ? updateTicketStatus : null}
                        statusUpdating={statusUpdating} onSubmit={() => goToSubmit()}
                        highlightTicketId={openTicketId}   // ← ADD THIS

                    />
                )}

                {tab === 'contact' && <ContactTab />}
            </main>

            {submitModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4"
                    style={{ background: 'rgba(2, 6, 23, 0.65)', backdropFilter: 'blur(4px)' }}
                    onClick={() => setSubmitModalOpen(false)}
                >
                    <div
                        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl relative shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => setSubmitModalOpen(false)}
                            className="absolute right-4 top-4 z-10 w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer"
                            style={{ background: 'var(--crm-surface, #fff)', borderColor: 'rgba(148,163,184,0.3)', color: '#64748B' }}
                        >
                            <AppIcon name="close" className="text-[16px]" />
                        </button>
                        <SubmitTicketTab
                            form={form} setForm={setForm}
                            submitting={submitting} submitSuccess={submitSuccess} submitError={submitError}
                            onSubmit={submitTicket}
                            onViewTickets={() => { setSubmitModalOpen(false); setTab('tickets') }}
                            onSubmitAnother={() => setSubmitSuccess(false)}
                            name={name} email={email} companyName={companyName}
                        />
                    </div>
                </div>
            )}
        </div>
    )
}