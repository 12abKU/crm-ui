import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import Skeleton from 'react-loading-skeleton'
import { T } from '../constants/theme'
import TopBar from '../components/TopBar'
import ContactRow from '../components/conversations/ContactRow'
import EmailBubble from '../components/conversations/EmailBubble'
import WhatsAppBubble from '../components/conversations/WhatsAppBubble'
import { getEmailTimestamp, normalizeSubject } from '../components/conversations/conversationUtils'
import CustomSelect from '../components/ui/CustomSelect'
import api from '../api'
import { useDialog } from '../contexts/DialogContext'
import { isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../utils/licensing'
import AppIcon from '../components/ui/AppIcon'

// ── Compose Panel ──────────────────────────────────────────────────────────────
function ComposePanel({ contact, replyTo, onSent, onClose }) {
    const { prompt } = useDialog()
    const auth = useSelector(state => state.auth)
    const emailTemplatesUnlocked = auth.role === 'SUPER_ADMIN' || isFeatureEnabled(auth.entitlements, 'emailTemplates')
    const gmailUnlocked = auth.role === 'SUPER_ADMIN' || isFeatureEnabled(auth.entitlements, 'gmail')
    const cleanReplySubject = (replyTo?.subject || '').trim()
    const [subject, setSubject] = useState(
        replyTo
            ? (cleanReplySubject
                ? (/^re:/i.test(cleanReplySubject) ? cleanReplySubject : `Re: ${cleanReplySubject}`)
                : 'Re: ')
            : ''
    )
    const [body, setBody] = useState('')
    const [templates, setTemplates] = useState([])
    const [sending, setSending] = useState(false)
    const [error, setError] = useState('')
    
    const editorRef = useRef(null)

    useEffect(() => {
        if (!emailTemplatesUnlocked) {
            setTemplates([])
            return
        }
        api.get('/api/email-templates', { suppressErrorToast: true })
            .then(r => setTemplates(r.data))
            .catch(() => setTemplates([]))
    }, [emailTemplatesUnlocked])

    useEffect(() => {
        editorRef.current?.focus()
    }, [])

    const interpolateLocal = (text, contact, user) => {
        if (!text) return ''
        return text
            .replace(/\{\{contact\.firstName\}\}/g, contact.firstName || '')
            .replace(/\{\{contact\.lastName\}\}/g, contact.lastName || '')
            .replace(/\{\{contact\.email\}\}/g, contact.email || '')
            .replace(/\{\{user\.name\}\}/g, user.name || '')
            .replace(/\{\{deal\.title\}\}/g, '')
            .replace(/\{\{deal\.amount\}\}/g, '')
    }

    const handleTemplateSelect = (e) => {
        const id = e.target.value
        const selected = templates.find(t => String(t.id) === String(id))
        if (selected) {
            const interpolatedBody = interpolateLocal(selected.body, contact, auth)
            const interpolatedSubject = interpolateLocal(selected.subject, contact, auth)
            setSubject(interpolatedSubject)
            setBody(interpolatedBody)
            if (editorRef.current) {
                editorRef.current.innerHTML = interpolatedBody
            }
        }
        // No need to reset e.target.value since CustomSelect is stateless without a value prop
    }

    const execCmd = (cmd, val = null) => {
        document.execCommand(cmd, false, val)
        editorRef.current?.focus()
        if (editorRef.current) {
            setBody(editorRef.current.innerHTML)
        }
    }

    const handleInput = () => {
        if (editorRef.current) {
            setBody(editorRef.current.innerHTML)
        }
    }

    const send = async () => {
        if (!gmailUnlocked) {
            const meta = resolveFeatureMeta(auth.entitlements, 'gmail', 'Gmail Integration')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        if (!subject.trim()) { setError('Subject is required.'); return }
        if (!body.trim() || body === '<br>') { setError('Message body cannot be empty.'); return }
        setSending(true)
        setError('')
        try {
            await api.post('/api/gmail/send', {
                contactId: contact.id,
                subject: subject.trim(),
                body: body.trim(),
                threadId: replyTo?.threadId ?? null,
            })
            onSent()
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to send email. Please try again.')
        } finally {
            setSending(false)
        }
    }

    return (
        <div style={{
            position: 'relative',
            flexShrink: 0,
            background: T.surface,
            borderTop: `2px solid ${T.primary}40`,
            boxShadow: '0 -6px 24px rgba(0,0,0,0.12)',
            zIndex: 10,
            display: 'flex', flexDirection: 'column',
            maxHeight: '50%',
            animation: 'composeSlideUp 0.18s ease',
        }}>
            <style>{`
                @keyframes composeSlideUp { from { transform: translateY(20px); opacity: 0; } to { transform: none; opacity: 1; } }
                .rich-editor:empty:before {
                    content: attr(placeholder);
                    color: #94a3b8;
                    cursor: text;
                }
            `}</style>

            {/* Header */}
            <div style={{
                padding: '12px 16px', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between', borderBottom: `1px solid ${T.borderSubtle}`,
                background: T.surfaceRaised, flexShrink: 0,
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AppIcon name={replyTo ? 'reply' : 'edit'} className="filled" style={{ fontSize: 16, color: T.primary }} />
                    <span style={{ fontSize: 13, fontWeight: 800, color: T.textPrimary }}>
                        {replyTo ? 'Reply' : 'New Email'} — {contact.firstName} {contact.lastName}
                    </span>
                </div>
                <button onClick={onClose} style={{ color: T.textMuted, background: 'none', border: 'none', cursor: 'pointer' }}>
                    <AppIcon name="close" style={{ fontSize: 18 }} />
                </button>
            </div>

            {/* To field (read-only) */}
            <div style={{ padding: '10px 16px', borderBottom: `1px solid ${T.borderSubtle}`, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, width: 40 }}>To</span>
                <span style={{ fontSize: 13, color: T.textPrimary, fontWeight: 600 }}>{contact.email}</span>
            </div>

            {/* Subject */}
            <div style={{ padding: '10px 16px', borderBottom: `1px solid ${T.borderSubtle}`, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, width: 40 }}>Subject</span>
                <input
                    value={subject}
                    onChange={e => setSubject(e.target.value)}
                    placeholder="Email subject..."
                    style={{
                        flex: 1, border: 'none', outline: 'none', background: 'transparent',
                        fontSize: 13, color: T.textPrimary, fontFamily: 'Manrope, sans-serif',
                    }}
                />
            </div>

            {/* Formatting Toolbar */}
            <div style={{
                display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, padding: '6px 12px',
                background: T.surfaceRaised, borderBottom: `1px solid ${T.borderSubtle}`,
                flexShrink: 0,
            }}>
                <button type="button" onClick={() => execCmd('bold')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Bold">
                    <AppIcon name="format_bold" className="text-[18px] font-bold" />
                </button>
                <button type="button" onClick={() => execCmd('italic')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Italic">
                    <AppIcon name="format_italic" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('underline')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Underline">
                    <AppIcon name="format_underlined" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('strikeThrough')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Strikethrough">
                    <AppIcon name="format_strikethrough" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('insertUnorderedList')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Bullet List">
                    <AppIcon name="format_list_bulleted" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('hiliteColor', '#93C5FD')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Highlight">
                    <AppIcon name="border_color" className="text-[18px]" />
                </button>

                <div style={{ width: 1, height: 18, background: T.borderSubtle, margin: '0 4px' }} />

                <button type="button" onClick={() => execCmd('justifyLeft')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Align Left">
                    <AppIcon name="format_align_left" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('justifyCenter')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Align Center">
                    <AppIcon name="format_align_center" className="text-[18px]" />
                </button>
                <button type="button" onClick={() => execCmd('justifyRight')} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Align Right">
                    <AppIcon name="format_align_right" className="text-[18px]" />
                </button>

                <div style={{ width: 1, height: 18, background: T.borderSubtle, margin: '0 4px' }} />

                <button type="button" onClick={async () => {
                    const url = await prompt({
                        title: 'Insert Link',
                        message: 'Enter link URL (e.g. https://google.com):'
                    });
                    if (url) execCmd('createLink', url);
                }} className="w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" style={{ color: T.textSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }} title="Insert Link">
                    <AppIcon name="link" className="text-[18px]" />
                </button>

                <div className="relative w-8 h-8 rounded hover:bg-slate-100 flex items-center justify-center" title="Text Color" style={{ cursor: 'pointer' }}>
                    <AppIcon name="format_color_text" className="text-[18px]" style={{ color: T.textSecondary }} />
                    <input type="color" onChange={(e) => execCmd('foreColor', e.target.value)} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }} />
                </div>

                {/* Templates Selector */}
                {templates.length > 0 && (
                    <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, minWidth: '140px', maxWidth: '250px', flex: '0 1 auto' }}>
                        <AppIcon name="description" className="text-[15px]" style={{ color: T.textMuted }} />
                        <div className="flex-1 min-w-0">
                            <CustomSelect
                                onChange={handleTemplateSelect}
                                placeholder="Insert Template"
                                menuPlacement="bottom"
                            >
                                <option value="" disabled>-- Insert Template --</option>
                                {templates.map(t => (
                                    <option key={t.id} value={t.id}>{t.name}</option>
                                ))}
                            </CustomSelect>
                        </div>
                    </div>
                )}
            </div>

            {/* Rich Editor */}
            <div
                ref={editorRef}
                contentEditable
                onInput={handleInput}
                className="rich-editor"
                placeholder="Write your message here..."
                style={{
                    flex: 1, padding: '14px 16px', outline: 'none',
                    overflowY: 'auto', background: 'transparent',
                    fontSize: 13, color: T.textPrimary, lineHeight: 1.6,
                    fontFamily: 'Manrope, sans-serif', minHeight: 120,
                }}
            />

            {/* Footer */}
            <div style={{
                padding: '10px 16px', borderTop: `1px solid ${T.borderSubtle}`,
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0,
                background: T.surfaceRaised,
            }}>
                <div style={{ flex: 1 }}>
                    {error && (
                        <p style={{ fontSize: 12, color: T.error, fontWeight: 600 }}>
                            <AppIcon name="error" style={{ fontSize: 13, verticalAlign: 'middle', marginRight: 4 }} />
                            {error}
                        </p>
                    )}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={onClose} className="crm-btn-ghost" style={{ padding: '8px 16px', fontSize: 12 }}>
                        Discard
                    </button>
                    <button
                        onClick={send}
                        disabled={sending}
                        className="crm-btn-primary"
                        style={{ padding: '8px 16px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                        <AppIcon name="send" className="filled" style={{ fontSize: 14 }} />
                        {sending ? 'Sending...' : 'Send'}
                    </button>
                </div>
            </div>
        </div>
    )
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function Conversations() {
    const { confirm } = useDialog()
    const navigate = useNavigate()
    const { entitlements, role } = useSelector(state => state.auth)
    const isAdminUser = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN' || role === 'SUPER_ADMIN'
    const gmailUnlocked = role === 'SUPER_ADMIN' || isFeatureEnabled(entitlements, 'gmail')
    const whatsappUnlocked = role === 'SUPER_ADMIN' || isFeatureEnabled(entitlements, 'whatsapp')
    const [gmailStatus, setGmailStatus] = useState(null)
    const [statusLoading, setStatusLoading] = useState(() => gmailUnlocked)
    const [whatsappStatus, setWhatsappStatus] = useState(() => ({ loading: whatsappUnlocked, configured: false }))
    const [connecting, setConnecting] = useState(false)
    const [contacts, setContacts] = useState([])
    const [contactsLoading, setContactsLoading] = useState(true)
    const [search, setSearch] = useState('')
    const [selectedContact, setSelectedContact] = useState(null)
    const [emails, setEmails] = useState([])
    const [emailsLoading, setEmailsLoading] = useState(false)
    const [emailCounts, setEmailCounts] = useState({})
    const [compose, setCompose] = useState(null) // null | 'new' | { replyTo: email }
    const [sentSuccess, setSentSuccess] = useState(false)

    // WhatsApp channel state
    const [channel, setChannel] = useState(() => (gmailUnlocked ? 'email' : (whatsappUnlocked ? 'whatsapp' : 'email'))) // 'email' | 'whatsapp'
    const [summaryOpen, setSummaryOpen] = useState(false)
    const [whatsappMessages, setWhatsappMessages] = useState([])
    const [whatsappPage, setWhatsappPage] = useState(0)
    const [whatsappHasOlder, setWhatsappHasOlder] = useState(false)
    const [whatsappLoading, setWhatsappLoading] = useState(false)
    const [whatsappLoadingOlder, setWhatsappLoadingOlder] = useState(false)
    const [gmailNextToken, setGmailNextToken] = useState(null)
    const [gmailHasMore, setGmailHasMore] = useState(false)
    const [emailsLoadingMore, setEmailsLoadingMore] = useState(false)
    const [whatsappBody, setWhatsappBody] = useState('')
    const [sendingWhatsapp, setSendingWhatsapp] = useState(false)
    const [whatsappError, setWhatsappError] = useState('')

    const threadEndRef = useRef(null)
    const sortedEmails = useMemo(() => {
        return [...emails].sort((a, b) => getEmailTimestamp(a) - getEmailTimestamp(b))
    }, [emails])

    const [pinnedIds, setPinnedIds] = useState(() => {
        try {
            const saved = localStorage.getItem('crm_pinned_contacts')
            return saved ? JSON.parse(saved) : []
        } catch {
            return []
        }
    })

    const togglePin = (contactId) => {
        setPinnedIds(prev => {
            const next = prev.includes(contactId)
                ? prev.filter(id => id !== contactId)
                : [...prev, contactId]
            localStorage.setItem('crm_pinned_contacts', JSON.stringify(next))
            return next
        })
    }

    useEffect(() => {
        threadEndRef.current?.scrollIntoView({ behavior: 'auto' })
        const t = setTimeout(() => {
            threadEndRef.current?.scrollIntoView({ behavior: 'auto' })
        }, 100)
        return () => clearTimeout(t)
    }, [emails, whatsappMessages, channel, compose])

    useEffect(() => {
        let cancelled = false
        if (gmailUnlocked) {
            api.get('/api/gmail/status', { suppressErrorToast: true })
                .then(r => { if (!cancelled) setGmailStatus(r.data) })
                .catch(() => { if (!cancelled) setGmailStatus({ connected: false }) })
                .finally(() => { if (!cancelled) setStatusLoading(false) })
        }
        if (whatsappUnlocked) {
            api.get('/api/whatsapp/status', { suppressErrorToast: true })
                .then(r => { if (!cancelled) setWhatsappStatus({ loading: false, configured: Boolean(r.data?.configured), ...r.data }) })
                .catch(() => { if (!cancelled) setWhatsappStatus({ loading: false, configured: false }) })
        }
        return () => { cancelled = true }
    }, [gmailUnlocked, whatsappUnlocked])

    const [debouncedSearch, setDebouncedSearch] = useState('')

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search)
        }, 300)
        return () => clearTimeout(timer)
    }, [search])

    useEffect(() => {
        setContactsLoading(true)
        const q = debouncedSearch.trim()
        const url = q 
            ? `/api/contacts?page=0&size=100&search=${encodeURIComponent(q)}`
            : '/api/contacts?page=0&size=100'
        api.get(url)
            .then(r => setContacts(r.data.content ?? []))
            .catch(() => setContacts([]))
            .finally(() => setContactsLoading(false))
    }, [debouncedSearch])

    const fetchEmails = useCallback(async (contact, append = false, pageToken = null) => {
        if (!gmailUnlocked || !contact?.email) { setEmails([]); return }
        if (append) setEmailsLoadingMore(true)
        else setEmailsLoading(true)
        try {
            const params = new URLSearchParams({ contactId: String(contact.id), size: '25' })
            if (pageToken) params.set('pageToken', pageToken)
            const r = await api.get(`/api/gmail/emails/contact?${params}`)
            const data = r.data ?? {}
            const batch = data.messages ?? []
            setEmails(prev => append ? [...prev, ...batch] : batch)
            setGmailNextToken(data.nextPageToken ?? null)
            setGmailHasMore(Boolean(data.hasMore))
            if (!append) {
                setEmailCounts(prev => ({ ...prev, [contact.id]: batch.length }))
            }
        } catch {
            if (!append) setEmails([])
        } finally {
            setEmailsLoading(false)
            setEmailsLoadingMore(false)
        }
    }, [])

    const fetchWhatsappMessages = useCallback(async (contact, loadOlder = false, currentPage = 0) => {
        if (!whatsappUnlocked || !contact?.id) { setWhatsappMessages([]); return }
        if (loadOlder) setWhatsappLoadingOlder(true)
        else setWhatsappLoading(true)
        try {
            const page = loadOlder ? Math.max(0, currentPage - 1) : 0
            const latest = !loadOlder
            const r = await api.get(`/api/whatsapp/messages?contactId=${contact.id}&page=${page}&size=40&latest=${latest}`)
            const data = r.data ?? {}
            const batch = data.content ?? []
            setWhatsappMessages(prev => loadOlder ? [...batch, ...prev] : batch)
            setWhatsappPage(data.page ?? page)
            setWhatsappHasOlder(Boolean(data.hasMore))
        } catch {
            if (!loadOlder) setWhatsappMessages([])
        } finally {
            setWhatsappLoading(false)
            setWhatsappLoadingOlder(false)
        }
    }, [])

    useEffect(() => {
        if (selectedContact) {
            if (channel === 'email') {
                fetchEmails(selectedContact)
            } else if (channel === 'whatsapp') {
                fetchWhatsappMessages(selectedContact)
            }
        }
    }, [channel, selectedContact, fetchEmails, fetchWhatsappMessages])

    useEffect(() => {
        const handleWhatsappRealtime = (e) => {
            const msg = e.detail
            if (selectedContact && Number(msg.contactId) === Number(selectedContact.id)) {
                setWhatsappMessages(prev => {
                    if (prev.some(m => m.messageSid === msg.messageSid)) return prev
                    return [...prev, msg]
                })
            }
        }
        window.addEventListener('crm-whatsapp', handleWhatsappRealtime)
        return () => window.removeEventListener('crm-whatsapp', handleWhatsappRealtime)
    }, [selectedContact])

    useEffect(() => {
        const handleEmailRealtime = (e) => {
            const emailMsg = e.detail
            if (!emailMsg) return
            const matchesContact = selectedContact && (
                (emailMsg.contactId && Number(emailMsg.contactId) === Number(selectedContact.id)) ||
                (emailMsg.contact?.id && Number(emailMsg.contact.id) === Number(selectedContact.id)) ||
                (emailMsg.from && selectedContact.email && emailMsg.from.includes(selectedContact.email)) ||
                (emailMsg.to && selectedContact.email && emailMsg.to.includes(selectedContact.email))
            )
            if (matchesContact) {
                const normalized = {
                    ...emailMsg,
                    received: emailMsg.received !== undefined ? emailMsg.received : (emailMsg.isReceived !== undefined ? emailMsg.isReceived : emailMsg.direction === 'INBOUND'),
                    date: emailMsg.date || emailMsg.createdAt || new Date().toISOString()
                }
                setEmails(prev => {
                    if (prev.some(m => (m.id && String(m.id) === String(emailMsg.id)) || (m.messageId && emailMsg.messageId && m.messageId === emailMsg.messageId))) {
                        return prev
                    }
                    return [...prev, normalized]
                })
                setEmailCounts(prev => ({
                    ...prev,
                    [selectedContact.id]: (prev[selectedContact.id] || 0) + 1
                }))
            }
        }
        window.addEventListener('crm-email', handleEmailRealtime)
        return () => window.removeEventListener('crm-email', handleEmailRealtime)
    }, [selectedContact])

    const selectContact = (contact) => {
        setSelectedContact(contact)
        setEmails([])
        setWhatsappMessages([])
        setGmailNextToken(null)
        setGmailHasMore(false)
        setWhatsappPage(0)
        setWhatsappHasOlder(false)
        setCompose(null)
        setWhatsappError('')
    }

    const connectGmail = async () => {
        setConnecting(true)
        try {
            const r = await api.get('/api/gmail/auth-url')
            window.location.href = r.data.url
        } catch { setConnecting(false) }
    }

    const disconnect = async () => {
        const ok = await confirm({
            title: 'Disconnect Gmail Account',
            message: `Disconnect ${gmailStatus?.email || 'your Gmail account'}? You will need to sign in with Google again to send or sync emails from this account.`,
            confirmText: 'Disconnect',
            confirmColor: '#DC2626',
        })
        if (!ok) return
        await api.delete('/api/gmail/disconnect')
        const statusRes = await api.get('/api/gmail/status').catch(() => null)
        setGmailStatus(statusRes?.data ?? {
            connected: false,
            oauthConfigured: gmailStatus?.oauthConfigured,
            canConnectOwn: gmailStatus?.canConnectOwn,
        })
        if (selectedContact) fetchEmails(selectedContact)
    }

    const handleSent = () => {
        setCompose(null)
        setSentSuccess(true)
        setTimeout(() => setSentSuccess(false), 3000)
        if (selectedContact) fetchEmails(selectedContact)
    }

    const handleSendWhatsapp = async () => {
        if (!whatsappBody.trim() || sendingWhatsapp) return
        setSendingWhatsapp(true)
        setWhatsappError('')
        try {
            const r = await api.post('/api/whatsapp/send', {
                contactId: selectedContact.id,
                body: whatsappBody.trim()
            })
            setWhatsappMessages(prev => {
                if (prev.some(m => m.id === r.data.id)) return prev
                return [...prev, r.data]
            })
            setWhatsappBody('')
        } catch (err) {
            setWhatsappError(err?.response?.data?.message || 'Failed to send WhatsApp message')
        } finally {
            setSendingWhatsapp(false)
        }
    }

    const filtered = contacts.filter(contact => {
        const q = search.toLowerCase()
        return (
            contact.firstName?.toLowerCase().includes(q) ||
            contact.lastName?.toLowerCase().includes(q) ||
            contact.email?.toLowerCase().includes(q)
        )
    })

    const sortedContacts = [...filtered].sort((a, b) => {
        const aPinned = pinnedIds.includes(a.id)
        const bPinned = pinnedIds.includes(b.id)
        if (aPinned && !bPinned) return -1
        if (!aPinned && bPinned) return 1
        const nameA = `${a.firstName || ''} ${a.lastName || ''}`.toLowerCase()
        const nameB = `${b.firstName || ''} ${b.lastName || ''}`.toLowerCase()
        return nameA.localeCompare(nameB)
    })

    return (
        <div className="flex flex-col h-screen overflow-hidden">
            <TopBar />
            <div className="flex flex-1 min-h-0 overflow-hidden">

                {/* ── Left contact sidebar ─────────────────── */}
                <div className={`w-full md:w-72 shrink-0 flex flex-col overflow-hidden ${selectedContact ? 'hidden md:flex' : 'flex'}`}
                    style={{ background: T.surface, borderRight: `1px solid ${T.border}` }}>

                    <div className="px-5 pt-5 pb-4 shrink-0"
                        style={{ borderBottom: `1px solid ${T.borderSubtle}` }}>
                        <div className="flex items-center gap-2.5 mb-4">
                            <div className="w-8 h-8 rounded-xl flex items-center justify-center"
                                style={{ background: T.primaryDim }}>
                                <AppIcon name="forum" className="filled text-[16px]"
                                    style={{ color: T.primary }} />
                            </div>
                            <h2 className="text-base font-black" style={{ color: T.textPrimary, letterSpacing: '-0.01em' }}>
                                Conversations
                            </h2>
                        </div>

                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl transition-all"
                            style={{ background: T.bg, border: `1px solid ${T.border}` }}>
                            <AppIcon name="search" className="text-[15px]" style={{ color: T.textMuted }} />
                            <input
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder="Search contacts..."
                                className="flex-1 bg-transparent text-sm outline-none"
                                style={{ color: T.textPrimary }}
                            />
                            {search && (
                                <button onClick={() => setSearch('')} style={{ color: T.textMuted }}>
                                    <AppIcon name="close" className="text-[13px]" />
                                </button>
                            )}
                        </div>

                        {!contactsLoading && (
                            <p className="text-[10px] font-bold uppercase tracking-widest mt-3 px-1"
                                style={{ color: T.textMuted }}>
                                {filtered.length} contact{filtered.length !== 1 ? 's' : ''}
                            </p>
                        )}
                    </div>

                    <div className="flex-1 overflow-y-auto">
                        {contactsLoading ? (
                            [1, 2, 3, 4, 5].map(i => (
                                <div key={i} className="flex items-center gap-3 px-4 py-3">
                                    <Skeleton circle width={36} height={36} />
                                    <div>
                                        <Skeleton height={11} width={110} borderRadius={4} />
                                        <Skeleton height={10} width={80} borderRadius={4} className="mt-1" />
                                    </div>
                                </div>
                            ))
                        ) : filtered.length === 0 ? (
                            <div className="px-5 py-10 flex flex-col items-center gap-2">
                                <AppIcon name="person_search" className="text-[24px]" style={{ color: T.textMuted }} />
                                <p className="text-[13px]" style={{ color: T.textMuted }}>No contacts found</p>
                            </div>
                        ) : (
                            sortedContacts.map(contact => (
                                <ContactRow
                                    key={contact.id}
                                    contact={contact}
                                    selected={selectedContact}
                                    emailCount={emailCounts[contact.id] ?? null}
                                    isPinned={pinnedIds.includes(contact.id)}
                                    onPinToggle={() => togglePin(contact.id)}
                                    onClick={() => selectContact(contact)}
                                />
                            ))
                        )}
                    </div>

                    {!statusLoading && (
                        <div className="px-4 py-3 shrink-0"
                            style={{ borderTop: `1px solid ${T.border}` }}>
                            {gmailStatus?.connected ? (
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <div className="w-2 h-2 rounded-full shrink-0" style={{ background: T.onlineDot }} />
                                        <p className="text-[11px] font-semibold truncate"
                                            style={{ color: T.textSecondary }}
                                            title={gmailStatus.usingShared ? `Centralized Company Gmail: ${gmailStatus.email}` : gmailStatus.email}>
                                            {gmailStatus.usingShared ? `Shared: ${gmailStatus.email}` : gmailStatus.email}
                                        </p>
                                    </div>
                                    {gmailStatus.personalConnected ? (
                                        <button onClick={disconnect}
                                            className="text-[11px] font-bold px-2 py-1 rounded-lg transition-all shrink-0"
                                            style={{ color: T.error }}
                                            onMouseEnter={e => e.currentTarget.style.background = T.errorDim}
                                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                            Disconnect
                                        </button>
                                    ) : gmailStatus.canConnectOwn ? (
                                        <button onClick={connectGmail} disabled={connecting}
                                            className="text-[11px] font-bold px-2 py-1 rounded-lg shrink-0 hover:underline"
                                            style={{ color: T.primary }}>
                                            {connecting ? '...' : 'Use Mine'}
                                        </button>
                                    ) : (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                            Shared
                                        </span>
                                    )}
                                </div>
                            ) : gmailStatus?.oauthConfigured === false ? (
                                isAdminUser ? (
                                    <button onClick={() => navigate('/integrations?tab=channels&section=gmail')}
                                        className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-[12px] font-bold transition-all"
                                        style={{ background: T.primaryDim, color: T.primary }}>
                                        <AppIcon name="settings" className="text-[14px]" />
                                        Configure Gmail Keys
                                    </button>
                                ) : (
                                    <p className="text-[11px] text-center py-1" style={{ color: T.textMuted }}>
                                        Ask Admin to configure Gmail
                                    </p>
                                )
                            ) : gmailStatus?.canConnectOwn === false ? (
                                <p className="text-[11px] text-center py-1" style={{ color: T.textMuted }}>
                                    Ask Admin to connect shared Gmail
                                </p>
                            ) : (
                                <button onClick={connectGmail} disabled={connecting}
                                    className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-[12px] font-bold transition-all"
                                    style={{ background: T.primaryDim, color: T.primary }}
                                    onMouseEnter={e => e.currentTarget.style.background = `${T.primary}25`}
                                    onMouseLeave={e => e.currentTarget.style.background = T.primaryDim}>
                                    <AppIcon name="mail" className="text-[14px]" />
                                    {connecting ? 'Redirecting...' : 'Connect Gmail'}
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* ── Main content area ──────────────────────── */}
                <div className={`flex-1 flex flex-col min-w-0 overflow-hidden ${selectedContact ? 'flex' : 'hidden md:flex'}`} style={{ background: T.bg }}>
                    {!selectedContact ? (
                        <div className="flex-1 flex flex-col items-center justify-center gap-5">
                            <div className="relative">
                                <div className="w-20 h-20 rounded-3xl flex items-center justify-center"
                                    style={{
                                        background: `linear-gradient(135deg, ${T.primaryDim} 0%, ${T.primaryFaint} 100%)`,
                                        border: `1.5px solid ${T.primary}20`,
                                    }}>
                                    <AppIcon name="mark_email_read" className="filled text-[36px]"
                                        style={{ color: T.primary }} />
                                </div>
                                <div className="absolute -top-1 -right-1 w-3 h-3 rounded-full" style={{ background: T.primary + '40' }} />
                                <div className="absolute -bottom-1 -left-1 w-2 h-2 rounded-full" style={{ background: T.primary + '25' }} />
                            </div>
                            <div className="text-center">
                                <p className="text-base font-black" style={{ color: T.textPrimary }}>Select a contact</p>
                                <p className="text-[13px] mt-1.5 max-w-xs" style={{ color: T.textMuted }}>
                                    Pick a contact from the left to view their conversation
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col flex-1 min-h-0 overflow-hidden relative">

                            {/* Sent success toast */}
                            {sentSuccess && (
                                <div style={{
                                    position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)',
                                    background: T.success, color: '#fff', padding: '8px 18px', borderRadius: 20,
                                    fontSize: 13, fontWeight: 700, zIndex: 30, display: 'flex', alignItems: 'center', gap: 6,
                                    boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                                    animation: 'fadeIn 0.2s ease',
                                }}>
                                    <AppIcon name="check_circle" style={{ fontSize: 15 }} />
                                    Email sent successfully!
                                </div>
                            )}

                            {/* Contact header bar */}
                            <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4 shrink-0"
                                style={{ background: T.surface, borderBottom: `1px solid ${T.border}` }}>
                                
                                {/* Left side: Back, Avatar, Details */}
                                <div className="flex items-center gap-3 flex-1 min-w-[200px]">
                                    <button 
                                        onClick={() => setSelectedContact(null)}
                                        className="md:hidden flex items-center justify-center p-1.5 rounded-xl text-blue-600 transition-colors cursor-pointer shrink-0 -ml-1.5"
                                        style={{ color: T.primary }}
                                        onMouseEnter={e => e.currentTarget.style.background = T.primaryDim}
                                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                    >
                                        <AppIcon name="arrow_back" className="text-[20px]" />
                                    </button>
                                    <div className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0"
                                        style={{
                                            background: `linear-gradient(135deg, ${T.avatarGradFrom} 0%, ${T.avatarGradTo} 100%)`,
                                            color: '#fff',
                                        }}>
                                        {selectedContact.firstName.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <p className="text-sm font-black truncate" style={{ color: T.textPrimary }}>
                                                {selectedContact.firstName} {selectedContact.lastName}
                                            </p>
                                            <button 
                                                onClick={() => togglePin(selectedContact.id)}
                                                className="p-1 rounded-lg transition-all shrink-0"
                                                style={{ color: pinnedIds.includes(selectedContact.id) ? T.primary : T.textMuted }}
                                                title={pinnedIds.includes(selectedContact.id) ? "Unpin contact" : "Pin contact"}
                                                onMouseEnter={e => e.currentTarget.style.background = T.surfaceHigh}
                                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                                <AppIcon name="push_pin" className="text-[16px] block select-none" style={{ fontVariationSettings: pinnedIds.includes(selectedContact.id) ?"'FILL' 1" :"'FILL' 0" }} />
                                            </button>
                                            {selectedContact.account?.name && (
                                                <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 truncate max-w-[120px]"
                                                    style={{ background: T.surfaceHigh, color: T.textMuted, border: `1px solid ${T.borderSubtle}` }}>
                                                    <AppIcon name="business" className="text-[11px] shrink-0" />
                                                    <span className="truncate">{selectedContact.account.name}</span>
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] mt-0.5 truncate" style={{ color: T.textMuted }}>
                                            {selectedContact.email || 'No email address'} {selectedContact.phone && `· ${selectedContact.phone}`}
                                        </p>
                                    </div>
                                </div>

                                {/* Right side: Actions */}
                                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                                    {channel === 'email' && emails.length > 0 && (
                                        <span className="text-[11px] font-bold px-3 py-1 rounded-full shrink-0"
                                            style={{ background: T.primaryDim, color: T.primary }}>
                                            {emails.length} {emails.length === 1 ? 'email' : 'emails'}
                                        </span>
                                    )}
                                    {channel === 'whatsapp' && whatsappMessages.length > 0 && (
                                        <span className="text-[11px] font-bold px-3 py-1 rounded-full shrink-0"
                                            style={{ background: T.primaryDim, color: T.primary }}>
                                            {whatsappMessages.length} messages
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setSummaryOpen(true)}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-[12px] border transition-all shrink-0 cursor-pointer"
                                        style={{
                                            background: T.primaryDim,
                                            borderColor: `${T.primary}40`,
                                            color: T.primaryText,
                                        }}
                                        title="Conversation Summary"
                                    >
                                        <AppIcon name="auto_awesome" className="text-[14px]" />
                                        Summarize
                                    </button>
                                    <button onClick={() => channel === 'email' ? fetchEmails(selectedContact) : fetchWhatsappMessages(selectedContact)}
                                        className="p-2 rounded-xl transition-all shrink-0"
                                        style={{ color: T.textMuted }}
                                        title="Refresh thread"
                                        onMouseEnter={e => { e.currentTarget.style.background = T.border; e.currentTarget.style.color = T.textPrimary }}
                                        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = T.textMuted }}>
                                        <AppIcon name="refresh" className="text-[16px]" />
                                    </button>
                                    {/* ── Compose button for Email ── */}
                                    {channel === 'email' && gmailStatus?.connected && selectedContact.email && (
                                        <button
                                            onClick={() => setCompose('new')}
                                            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold text-[12px] transition-all shrink-0 flex-1 sm:flex-none"
                                            style={{ background: T.primary, color: '#fff', boxShadow: `0 2px 8px ${T.primary}40` }}
                                            onMouseEnter={e => e.currentTarget.style.background = T.primaryHover}
                                            onMouseLeave={e => e.currentTarget.style.background = T.primary}>
                                            <AppIcon name="edit" className="text-[14px]" />
                                            Compose
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* ── Channel Switcher Tab Bar ── */}
                            <div className="px-6 py-2 flex gap-3 shrink-0"
                                style={{ background: T.surface, borderBottom: `1px solid ${T.borderSubtle}` }}>
                                <button
                                    onClick={() => {
                                        if (!gmailUnlocked) {
                                            const meta = resolveFeatureMeta(entitlements, 'gmail', 'Gmail Integration')
                                            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                                            return
                                        }
                                        setChannel('email'); setCompose(null); setWhatsappError('');
                                    }}
                                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                    style={{
                                        background: channel === 'email' ? T.primaryDim : 'transparent',
                                        color: channel === 'email' ? T.primary : T.textMuted,
                                        opacity: gmailUnlocked ? 1 : 0.75,
                                    }}
                                >
                                    <AppIcon name={gmailUnlocked ? 'mail' : 'lock'} className="text-[15px]" />
                                    Email (Gmail)
                                    {!gmailUnlocked && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase" style={{ background: T.warningDim, color: T.warning }}>PRO</span>
                                    )}
                                </button>
                                <button
                                    onClick={() => {
                                        if (!whatsappUnlocked) {
                                            const meta = resolveFeatureMeta(entitlements, 'whatsapp', 'WhatsApp Business')
                                            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                                            return
                                        }
                                        setChannel('whatsapp'); setCompose(null); setWhatsappError('');
                                    }}
                                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                    style={{
                                        background: channel === 'whatsapp' ? T.primaryDim : 'transparent',
                                        color: channel === 'whatsapp' ? T.primary : T.textMuted,
                                        opacity: whatsappUnlocked ? 1 : 0.75,
                                    }}
                                >
                                    <AppIcon name={whatsappUnlocked ? 'sms' : 'lock'} className="text-[15px]" />
                                    WhatsApp
                                    {!whatsappUnlocked && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase" style={{ background: T.warningDim, color: T.warning }}>PRO</span>
                                    )}
                                </button>
                            </div>

                            {/* ── Dynamic Channel Contents ── */}
                            {channel === 'email' ? (
                                <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
                                    {!statusLoading && (
                                        !gmailStatus?.connected ? (
                                            <div className="mb-4 px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 text-xs"
                                                style={{ background: T.surfaceRaised, border: `1px solid ${T.borderSubtle}` }}>
                                                <div className="flex items-center gap-2 min-w-0" style={{ color: T.textMuted }}>
                                                    <AppIcon name="info" className="text-[16px] shrink-0" style={{ color: T.primary }} />
                                                    <span className="truncate">
                                                        {gmailStatus?.oauthConfigured === false
                                                            ? (isAdminUser
                                                                ? 'Google / Gmail OAuth keys are not configured yet. Add them in Integrations first.'
                                                                : 'Company email is not configured yet. Ask your Company Admin to add Google OAuth keys in Integrations.')
                                                            : gmailStatus?.canConnectOwn === false
                                                                ? 'Centralized company Gmail is not connected yet. Ask your Company Admin to connect it.'
                                                                : 'Viewing team email conversation history. Connect your Gmail to compose or reply directly.'}
                                                    </span>
                                                </div>
                                                {gmailStatus?.oauthConfigured === false ? (
                                                    isAdminUser && (
                                                        <button onClick={() => navigate('/integrations?tab=channels&section=gmail')}
                                                            className="font-bold shrink-0 hover:underline" style={{ color: T.primary }}>
                                                            Configure Keys
                                                        </button>
                                                    )
                                                ) : gmailStatus?.canConnectOwn !== false ? (
                                                    <button onClick={connectGmail} disabled={connecting}
                                                        className="font-bold shrink-0 hover:underline" style={{ color: T.primary }}>
                                                        {connecting ? 'Redirecting...' : 'Connect Gmail'}
                                                    </button>
                                                ) : null}
                                            </div>
                                        ) : gmailStatus?.usingShared ? (
                                            <div className="mb-4 px-4 py-2 rounded-xl flex items-center justify-between gap-3 text-xs"
                                                style={{ background: T.surfaceRaised, border: `1px solid ${T.borderSubtle}` }}>
                                                <div className="flex items-center gap-2 min-w-0" style={{ color: T.textMuted }}>
                                                    <AppIcon name="mail" className="text-[15px] shrink-0" style={{ color: T.primary }} />
                                                    <span className="truncate">Sending via centralized company Gmail (<strong>{gmailStatus.email}</strong>).</span>
                                                </div>
                                                {gmailStatus.canConnectOwn && (
                                                    <button onClick={connectGmail} disabled={connecting}
                                                        className="font-bold shrink-0 hover:underline" style={{ color: T.primary }}>
                                                        {connecting ? 'Redirecting...' : 'Connect my own Gmail'}
                                                    </button>
                                                )}
                                            </div>
                                        ) : null
                                    )}
                                    {emailsLoading ? (
                                        <div className="max-w-4xl mx-auto space-y-4">
                                            {[1, 2, 3].map((i) => (
                                                <div key={i} className="rounded-2xl border p-4 space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                                                    <Skeleton height={16} width="45%" borderRadius={6} />
                                                    <div className="flex items-center gap-3">
                                                        <Skeleton circle width={32} height={32} />
                                                        <div className="flex-1">
                                                            <Skeleton height={12} width="30%" borderRadius={4} />
                                                            <Skeleton height={10} width="70%" borderRadius={4} className="mt-1" />
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : !selectedContact.email ? (
                                        <div className="flex flex-col items-center py-16 gap-3">
                                            <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                                style={{ background: T.errorDim }}>
                                                <AppIcon name="person_off" className="filled text-[22px]"
                                                    style={{ color: T.error }} />
                                            </div>
                                            <p className="text-sm font-bold" style={{ color: T.textPrimary }}>No email address</p>
                                            <p className="text-[12px]" style={{ color: T.textMuted }}>Add an email to this contact first</p>
                                        </div>
                                    ) : emails.length === 0 ? (
                                        <div className="flex flex-col items-center py-16 gap-3">
                                            <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                                style={{ background: T.primaryDim }}>
                                                <AppIcon name="mail" className="filled text-[22px]"
                                                    style={{ color: T.primary }} />
                                            </div>
                                            <p className="text-sm font-bold" style={{ color: T.textPrimary }}>No emails found</p>
                                            <p className="text-[12px] text-center" style={{ color: T.textMuted }}>
                                                No emails with <strong>{selectedContact.email}</strong> in contact history
                                            </p>
                                            {gmailStatus?.connected && selectedContact.email ? (
                                                <button
                                                    onClick={() => setCompose('new')}
                                                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] font-bold mt-2"
                                                    style={{ background: T.primaryDim, color: T.primary }}>
                                                    <AppIcon name="edit" className="text-[14px]" />
                                                    Send first email
                                                </button>
                                            ) : (
                                                <button
                                                    onClick={() => {
                                                        if (gmailStatus?.oauthConfigured === false) {
                                                            if (isAdminUser) navigate('/integrations?tab=channels&section=gmail')
                                                        } else if (gmailStatus?.canConnectOwn !== false) {
                                                            connectGmail()
                                                        }
                                                    }}
                                                    disabled={connecting || (gmailStatus?.oauthConfigured === false && !isAdminUser) || (gmailStatus?.oauthConfigured !== false && gmailStatus?.canConnectOwn === false)}
                                                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] font-bold mt-2 disabled:opacity-60"
                                                    style={{ background: T.primaryDim, color: T.primary }}>
                                                    <AppIcon name={gmailStatus?.oauthConfigured === false ? 'settings' : 'mail'} className="text-[14px]" />
                                                    {gmailStatus?.oauthConfigured === false
                                                        ? (isAdminUser ? 'Configure Gmail Keys in Integrations' : 'Ask Admin to Configure Email')
                                                        : gmailStatus?.canConnectOwn === false
                                                            ? 'Ask Admin to Connect Company Gmail'
                                                            : (connecting ? 'Redirecting...' : 'Connect Gmail to send email')}
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <>
                                            {gmailHasMore && (
                                                <button
                                                    type="button"
                                                    disabled={emailsLoadingMore}
                                                    onClick={() => fetchEmails(selectedContact, true, gmailNextToken)}
                                                    className="w-full mb-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                                                    style={{ background: T.surfaceHigh, color: T.textSecondary, border: `1px solid ${T.border}` }}
                                                >
                                                    {emailsLoadingMore ? 'Loading…' : 'Load earlier emails'}
                                                </button>
                                            )}
                                            {sortedEmails.map((email, idx) => {
                                                const currSubj = normalizeSubject(email.subject) || '(No subject)'
                                                const currGroup = email.threadId || currSubj.toLowerCase()
                                                const prev = idx > 0 ? sortedEmails[idx - 1] : null
                                                const prevSubj = prev ? (normalizeSubject(prev.subject) || '(No subject)') : ''
                                                const prevGroup = prev ? (prev.threadId || prevSubj.toLowerCase()) : ''
                                                const showDivider = !prev || currGroup !== prevGroup
                                                return (
                                                    <div key={email.id || idx}>
                                                        {showDivider && (
                                                            <div className="flex items-center gap-3 my-4">
                                                                <div className="flex-1 h-px" style={{ background: T.borderSubtle }} />
                                                                <span
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border max-w-[75%]"
                                                                    style={{
                                                                        background: T.surfaceRaised,
                                                                        borderColor: T.border,
                                                                        color: T.textPrimary,
                                                                    }}
                                                                >
                                                                    <AppIcon name="mail" className="text-[12px] shrink-0" style={{ color: T.primary }} />
                                                                    <span className="truncate">{currSubj}</span>
                                                                </span>
                                                                <div className="flex-1 h-px" style={{ background: T.borderSubtle }} />
                                                            </div>
                                                        )}
                                                        <EmailBubble
                                                            email={email}
                                                            onReply={gmailStatus?.connected ? () => setCompose({ replyTo: email }) : null}
                                                        />
                                                    </div>
                                                )
                                            })}
                                            <div ref={threadEndRef} />
                                        </>
                                    )}
                                </div>
                            ) : (
                                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                                    {/* WhatsApp messages list */}
                                    <div className="flex-1 overflow-y-auto px-6 py-6">
                                        {!whatsappStatus.loading && !whatsappStatus.configured && (
                                            <div className="mb-4 px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 text-xs"
                                                style={{ background: T.surfaceRaised, border: `1px solid ${T.borderSubtle}` }}>
                                                <div className="flex items-center gap-2 min-w-0" style={{ color: T.textMuted }}>
                                                    <AppIcon name="info" className="text-[16px] shrink-0" style={{ color: T.primary }} />
                                                    <span className="truncate">
                                                        {isAdminUser
                                                            ? 'WhatsApp Business Cloud API is not configured yet. Add credentials in Integrations so your team can send & receive WhatsApp chats.'
                                                            : 'WhatsApp is not configured yet. Ask your Company Admin to add WhatsApp Cloud API keys in Integrations.'}
                                                    </span>
                                                </div>
                                                {isAdminUser && (
                                                    <button onClick={() => navigate('/integrations?tab=channels&section=whatsapp')}
                                                        className="font-bold shrink-0 hover:underline" style={{ color: T.primary }}>
                                                        Configure WhatsApp
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        {whatsappLoading ? (
                                            [1, 2, 3].map((_, i) => (
                                                <div key={i} className={`flex gap-2.5 mb-4 ${i % 2 === 0 ? 'justify-end' : 'justify-start'}`}>
                                                    <Skeleton height={50} width={200} borderRadius={16} />
                                                </div>
                                            ))
                                        ) : !whatsappStatus.loading && !whatsappStatus.configured && whatsappMessages.length === 0 ? (
                                            <div className="flex flex-col items-center py-16 gap-3">
                                                <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                                    style={{ background: T.primaryDim }}>
                                                    <AppIcon name="sms" className="filled text-[22px]"
                                                        style={{ color: T.primary }} />
                                                </div>
                                                <p className="text-sm font-bold" style={{ color: T.textPrimary }}>WhatsApp setup required</p>
                                                <p className="text-[12px] text-center max-w-sm" style={{ color: T.textMuted }}>
                                                    {isAdminUser
                                                        ? 'Add your Meta WhatsApp Phone Number ID & Access Token once in Integrations — every team member will automatically be able to chat here.'
                                                        : 'Your Company Admin needs to configure WhatsApp Business Cloud API in Integrations before you can send WhatsApp messages.'}
                                                </p>
                                                {isAdminUser && (
                                                    <button
                                                        onClick={() => navigate('/integrations?tab=channels&section=whatsapp')}
                                                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] font-bold mt-2"
                                                        style={{ background: T.primaryDim, color: T.primary }}>
                                                        <AppIcon name="settings" className="text-[14px]" />
                                                        Configure WhatsApp to send chat
                                                    </button>
                                                )}
                                            </div>
                                        ) : !selectedContact.phone ? (
                                            <div className="flex flex-col items-center py-16 gap-3">
                                                <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                                    style={{ background: T.errorDim }}>
                                                    <AppIcon name="phone_disabled" className="filled text-[22px]"
                                                        style={{ color: T.error }} />
                                                </div>
                                                <p className="text-sm font-bold" style={{ color: T.textPrimary }}>No phone number</p>
                                                <p className="text-[12px]" style={{ color: T.textMuted }}>Add a phone number to this contact first to send WhatsApp messages</p>
                                            </div>
                                        ) : whatsappMessages.length === 0 ? (
                                            <div className="flex flex-col items-center py-16 gap-3">
                                                <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                                    style={{ background: T.primaryDim }}>
                                                    <AppIcon name="forum" className="filled text-[22px]"
                                                        style={{ color: T.primary }} />
                                                </div>
                                                <p className="text-sm font-bold" style={{ color: T.textPrimary }}>No messages yet</p>
                                                <p className="text-[12px] text-center" style={{ color: T.textMuted }}>
                                                    Send your first WhatsApp message to <strong>{selectedContact.phone}</strong> below
                                                </p>
                                            </div>
                                        ) : (
                                            <>
                                                {whatsappHasOlder && (
                                                    <button
                                                        type="button"
                                                        disabled={whatsappLoadingOlder}
                                                        onClick={() => fetchWhatsappMessages(selectedContact, true, whatsappPage)}
                                                        className="w-full mb-4 py-2 rounded-xl text-xs font-bold"
                                                        style={{ background: T.surfaceHigh, color: T.textSecondary, border: `1px solid ${T.border}` }}
                                                    >
                                                        {whatsappLoadingOlder ? 'Loading…' : 'Load older messages'}
                                                    </button>
                                                )}
                                                {whatsappMessages.map(msg => (
                                                    <WhatsAppBubble
                                                        key={msg.id}
                                                        msg={msg}
                                                    />
                                                ))}
                                                <div ref={threadEndRef} />
                                            </>
                                        )}
                                    </div>

                                    {/* WhatsApp messaging inputs */}
                                    {selectedContact.phone && whatsappStatus.configured && (
                                        <div style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            borderTop: `1px solid ${T.border}`,
                                            background: T.surface
                                        }}>
                                            {whatsappError && (
                                                <div style={{
                                                    padding: '10px 24px',
                                                    background: T.errorDim,
                                                    color: T.error,
                                                    fontSize: '12px',
                                                    fontWeight: 600,
                                                    display: 'flex',
                                                    alignItems: 'flex-start',
                                                    gap: 8,
                                                    borderBottom: `1px solid ${T.border}`
                                                }}>
                                                    <AppIcon name="error" className="text-[16px] shrink-0 mt-0.5" />
                                                    <span style={{ flex: 1, wordBreak: 'break-word', lineHeight: 1.4 }}>{whatsappError}</span>
                                                    <button onClick={() => setWhatsappError('')} className="shrink-0" style={{ color: T.error, background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginTop: 2 }}>
                                                        <AppIcon name="close" className="text-[14px]" />
                                                    </button>
                                                </div>
                                            )}
                                            <div style={{
                                                padding: '12px 24px',
                                                display: 'flex',
                                                gap: 12,
                                                alignItems: 'center'
                                            }}>
                                                <input
                                                    value={whatsappBody}
                                                    onChange={e => { setWhatsappBody(e.target.value); setWhatsappError(''); }}
                                                    placeholder="Type a WhatsApp message..."
                                                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendWhatsapp(); } }}
                                                    className="flex-1 px-4 py-2.5 rounded-xl text-sm outline-none"
                                                    style={{
                                                        background: T.surfaceRaised,
                                                        border: `1px solid ${T.border}`,
                                                        color: T.textPrimary,
                                                    }}
                                                    disabled={sendingWhatsapp}
                                                />
                                                <button
                                                    onClick={handleSendWhatsapp}
                                                    disabled={sendingWhatsapp || !whatsappBody.trim()}
                                                    className="crm-btn-primary flex items-center justify-center"
                                                    style={{
                                                        width: 40,
                                                        height: 40,
                                                        borderRadius: 12,
                                                        padding: 0,
                                                        opacity: (sendingWhatsapp || !whatsappBody.trim()) ? 0.5 : 1
                                                    }}
                                                >
                                                    <AppIcon name="send" className="text-[18px]" />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Compose panel docks at bottom inside flex column so email list shifts up cleanly */}
                            {channel === 'email' && compose && (
                                <ComposePanel
                                    contact={selectedContact}
                                    replyTo={compose === 'new' ? null : compose.replyTo}
                                    onSent={handleSent}
                                    onClose={() => setCompose(null)}
                                />
                            )}

                            {/* Thread Summary Popup (UI Placeholder for upcoming AI/Rules Summarizer) */}
                            {summaryOpen && (
                                <div
                                    className="fixed inset-0 z-50 flex items-center justify-center p-4"
                                    style={{ background: 'rgba(2, 6, 23, 0.65)', backdropFilter: 'blur(4px)' }}
                                    onClick={() => setSummaryOpen(false)}
                                >
                                    <div
                                        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl space-y-4"
                                        style={{ background: T.surface, borderColor: T.border }}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <div
                                                    className="w-8 h-8 rounded-xl flex items-center justify-center"
                                                    style={{ background: T.primaryDim, color: T.primaryText }}
                                                >
                                                    <AppIcon name="auto_awesome" className="text-[18px]" />
                                                </div>
                                                <div>
                                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                                        Conversation Summary
                                                    </h3>
                                                    <p className="text-[11px]" style={{ color: T.textMuted }}>
                                                        {selectedContact?.firstName} {selectedContact?.lastName} · {channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                                                    </p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setSummaryOpen(false)}
                                                className="w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer"
                                                style={{ borderColor: T.border, color: T.textMuted }}
                                            >
                                                <AppIcon name="close" className="text-[16px]" />
                                            </button>
                                        </div>

                                        <div
                                            className="rounded-xl border p-4 space-y-2 text-xs"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textSecondary }}
                                        >
                                            <div className="font-bold" style={{ color: T.textPrimary }}>
                                                Summary Box (Preview UI)
                                            </div>
                                            <p style={{ color: T.textMuted }}>
                                                Thread summarization will appear here in a future update — showing key discussion points, extracted pricing/dates, and pending follow-ups.
                                            </p>
                                        </div>

                                        <div className="flex justify-end">
                                            <button
                                                type="button"
                                                onClick={() => setSummaryOpen(false)}
                                                className="crm-btn-primary text-xs px-4 py-1.5"
                                            >
                                                Close
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
