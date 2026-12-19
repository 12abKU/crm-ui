import { useState } from 'react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import api from '../../api'
import {
    decodeHtml,
    formatEmailDate,
    formatFileSize,
    formatShortEmailDate,
    parseEmailSender,
    sanitizeEmailHtml,
    splitPlainTextQuote,
    stripHtml,
} from './conversationUtils'
import AppIcon from '../ui/AppIcon'

export function GmailInboxRow({ thread, onOpen }) {
    const messages = thread?.messages || []
    const lastMsg = messages[messages.length - 1]
    const hasAttachment = messages.some(
        (m) => (Array.isArray(m.attachments) && m.attachments.length > 0) || /drive\.google\.com|gmail_chip/i.test(m.body || '')
    )

    const participantNames = []
    messages.forEach((m) => {
        const s = parseEmailSender(m)
        const shortName = s.name.split(' ')[0] || s.name
        if (shortName && !participantNames.includes(shortName)) {
            participantNames.push(shortName)
        }
    })
    const participantsLabel =
        participantNames.length > 2
            ? `${participantNames.slice(0, 2).join(', ')}...`
            : participantNames.join(', ') || 'Email'

    const rawPreview = stripHtml(lastMsg?.snippet || lastMsg?.body || '')
    const preview = rawPreview || '(No text preview)'

    return (
        <button
            type="button"
            onClick={() => onOpen(thread.key)}
            className="w-full px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer"
            style={{
                borderBottom: `1px solid ${T.borderSubtle}`,
                background: 'transparent',
            }}
            onMouseEnter={(e) => {
                e.currentTarget.style.background = T.surfaceRaised
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
            }}
        >
            <div
                className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
                style={{
                    background: lastMsg?.received ? T.secondaryDim : T.primaryDim,
                    color: lastMsg?.received ? T.secondary : T.primary,
                }}
            >
                {(participantNames[0] || 'M').charAt(0).toUpperCase()}
            </div>

            <div className="w-36 sm:w-44 shrink-0 flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-bold truncate" style={{ color: T.textPrimary }}>
                    {participantsLabel}
                </span>
                {messages.length > 1 && (
                    <span
                        className="text-[10px] font-bold px-1.5 py-0.2 rounded-full shrink-0"
                        style={{ background: T.surfaceHigh, color: T.textMuted }}
                    >
                        {messages.length}
                    </span>
                )}
            </div>

            <div className="flex-1 min-w-0 flex items-center gap-2">
                <span className="text-xs font-bold truncate shrink-0 max-w-[45%]" style={{ color: T.textPrimary }}>
                    {thread.subject || '(No subject)'}
                </span>
                <span className="text-xs truncate" style={{ color: T.textMuted }}>
                    — {preview}
                </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
                {hasAttachment && (
                    <AppIcon name="attach_file" className="text-[15px]" style={{ color: T.textMuted }} />
                )}
                <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: T.textMuted }}>
                    {formatShortEmailDate(lastMsg?.date, lastMsg?.timestamp)}
                </span>
            </div>
        </button>
    )
}

function EmailMessageItem({ email, defaultExpanded, onReply }) {
    const [expanded, setExpanded] = useState(defaultExpanded)
    const [showQuoted, setShowQuoted] = useState(false)
    const [downloadingId, setDownloadingId] = useState(null)

    const isReceived = email.received
    const sender = parseEmailSender(email)
    const initial = (sender.name || '?').charAt(0).toUpperCase()
    const rawBody = email.body || ''
    const isHtml = /<[a-z][\s\S]*>/i.test(rawBody)
    const htmlParts = isHtml ? sanitizeEmailHtml(rawBody) : { mainHtml: '', quotedHtml: '' }
    const plainSource = isHtml ? stripHtml(rawBody) : decodeHtml(rawBody)
    const { main: plainMain, quoted: plainQuoted } = isHtml
        ? { main: '', quoted: '' }
        : splitPlainTextQuote(plainSource)
    const preview =
        stripHtml(email.snippet || '') ||
        plainSource.slice(0, 140) ||
        '(No text content)'
    const attachments = Array.isArray(email.attachments) ? email.attachments : []

    const handleDownloadAttachment = async (att) => {
        if (!email.id || !att?.attachmentId) return
        setDownloadingId(att.attachmentId)
        try {
            const res = await api.get(
                `/api/gmail/messages/${encodeURIComponent(email.id)}/attachments/${encodeURIComponent(att.attachmentId)}`,
                {
                    params: {
                        filename: att.filename || 'attachment',
                        mimeType: att.mimeType || 'application/octet-stream',
                    },
                    responseType: 'blob',
                }
            )
            const blobUrl = window.URL.createObjectURL(new Blob([res.data]))
            const link = window.document.createElement('a')
            link.href = blobUrl
            link.setAttribute('download', att.filename || 'attachment')
            window.document.body.appendChild(link)
            link.click()
            link.remove()
            window.URL.revokeObjectURL(blobUrl)
        } catch {
            toast.error('Failed to download attachment')
        } finally {
            setDownloadingId(null)
        }
    }

    return (
        <div
            style={{
                borderTop: `1px solid ${T.borderSubtle}`,
                background: expanded ? T.surface : T.surfaceRaised,
            }}
        >
            <div
                role="button"
                tabIndex={0}
                onClick={() => setExpanded((v) => !v)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setExpanded((v) => !v)
                    }
                }}
                className="w-full px-5 py-3.5 flex items-start gap-3 text-left cursor-pointer"
            >
                <div
                    className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5"
                    style={{
                        background: isReceived ? T.secondaryDim : T.primaryDim,
                        color: isReceived ? T.secondary : T.primary,
                    }}
                >
                    {initial}
                </div>

                <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <span className="text-xs font-bold truncate" style={{ color: T.textPrimary }}>
                                {sender.name}
                            </span>
                            {sender.address && (
                                <span className="text-[11px] truncate" style={{ color: T.textMuted }}>
                                    &lt;{sender.address}&gt;
                                </span>
                            )}
                            {attachments.length > 0 && (
                                <AppIcon name="attach_file" className="text-[14px]" style={{ color: T.textMuted }} />
                            )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                {formatEmailDate(email.date, email.timestamp)}
                            </span>
                            {onReply && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        onReply(email)
                                    }}
                                    title="Reply to this message"
                                    className="p-1 rounded-lg transition-colors cursor-pointer"
                                    style={{ color: T.textMuted }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.background = T.primaryDim
                                        e.currentTarget.style.color = T.primary
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.background = 'transparent'
                                        e.currentTarget.style.color = T.textMuted
                                    }}
                                >
                                    <AppIcon name="reply" className="text-[16px]" />
                                </button>
                            )}
                            <AppIcon
                                name={expanded ? 'expand_less' : 'expand_more'}
                                className="text-[16px]"
                                style={{ color: T.textMuted }}
                            />
                        </div>
                    </div>

                    {expanded ? (
                        <p className="text-[11px] mt-0.5 truncate" style={{ color: T.textMuted }}>
                            to {email.to || (isReceived ? 'me' : 'recipient')}
                        </p>
                    ) : (
                        <p className="text-xs mt-1 truncate" style={{ color: T.textSecondary }}>
                            {preview}
                        </p>
                    )}
                </div>
            </div>

            {expanded && (
                <div className="px-5 pb-5 pl-[68px] space-y-3">
                    {isHtml && htmlParts.mainHtml ? (
                        <div className="space-y-2">
                            <div
                                className="gmail-email-body text-[13px] leading-relaxed overflow-x-auto select-text"
                                style={{ color: T.textPrimary, wordBreak: 'break-word' }}
                                dangerouslySetInnerHTML={{ __html: htmlParts.mainHtml }}
                            />
                            {htmlParts.quotedHtml && (
                                <div>
                                    <button
                                        type="button"
                                        onClick={() => setShowQuoted((v) => !v)}
                                        title={showQuoted ? 'Hide quoted text' : 'Show trimmed content'}
                                        className="inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer"
                                        style={{
                                            background: T.surfaceRaised,
                                            borderColor: T.border,
                                            color: T.textMuted,
                                        }}
                                    >
                                        {showQuoted ? 'Hide quoted' : '•••'}
                                    </button>
                                    {showQuoted && (
                                        <div
                                            className="gmail-email-body mt-2 pl-3 border-l-2 text-xs overflow-x-auto select-text"
                                            style={{ borderColor: T.border, color: T.textMuted, wordBreak: 'break-word' }}
                                            dangerouslySetInnerHTML={{ __html: htmlParts.quotedHtml }}
                                        />
                                    )}
                                </div>
                            )}
                        </div>
                    ) : plainMain ? (
                        <div className="space-y-2">
                            <div
                                className="text-[13px] leading-relaxed whitespace-pre-wrap select-text"
                                style={{ color: T.textPrimary, wordBreak: 'break-word' }}
                            >
                                {plainMain}
                            </div>
                            {plainQuoted && (
                                <div>
                                    <button
                                        type="button"
                                        onClick={() => setShowQuoted((v) => !v)}
                                        title={showQuoted ? 'Hide quoted text' : 'Show trimmed content'}
                                        className="inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer"
                                        style={{
                                            background: T.surfaceRaised,
                                            borderColor: T.border,
                                            color: T.textMuted,
                                        }}
                                    >
                                        {showQuoted ? 'Hide quoted' : '•••'}
                                    </button>
                                    {showQuoted && (
                                        <div
                                            className="mt-2 pl-3 border-l-2 text-xs whitespace-pre-wrap select-text"
                                            style={{ borderColor: T.border, color: T.textMuted, wordBreak: 'break-word' }}
                                        >
                                            {plainQuoted}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <p className="text-xs italic" style={{ color: T.textMuted }}>
                            (No message body)
                        </p>
                    )}

                    {attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-2">
                            {attachments.map((att) => (
                                <button
                                    key={att.attachmentId}
                                    type="button"
                                    onClick={() => handleDownloadAttachment(att)}
                                    disabled={downloadingId === att.attachmentId}
                                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60"
                                    style={{
                                        background: T.surfaceRaised,
                                        borderColor: T.border,
                                        color: T.textPrimary,
                                    }}
                                >
                                    <AppIcon name="description" className="text-[15px]" style={{ color: T.primary }} />
                                    <span className="truncate max-w-[220px]">{att.filename || 'Attachment'}</span>
                                    {att.size > 0 && (
                                        <span className="text-[10px]" style={{ color: T.textMuted }}>
                                            ({formatFileSize(att.size)})
                                        </span>
                                    )}
                                    <AppIcon
                                        name={downloadingId === att.attachmentId ? 'hourglass_empty' : 'download'}
                                        className="text-[14px]"
                                        style={{ color: T.primary }}
                                    />
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

export default function GmailThreadView({ thread, totalThreads = 1, onBack, onReply }) {
    const messages = thread?.messages || []
    const lastMessage = messages[messages.length - 1]

    return (
        <div
            className="rounded-2xl border overflow-hidden shadow-xs"
            style={{ background: T.surface, borderColor: T.border }}
        >
            <style>{`
                .gmail-email-body a {
                    color: ${T.primary};
                    text-decoration: underline;
                }
                .gmail-email-body a.crm-drive-chip,
                .gmail-email-body .crm-drive-chip {
                    display: inline-flex !important;
                    align-items: center !important;
                    gap: 8px !important;
                    padding: 7px 12px !important;
                    margin-top: 8px !important;
                    border-radius: 10px !important;
                    background: ${T.surfaceRaised} !important;
                    border: 1px solid ${T.border} !important;
                    color: ${T.textPrimary} !important;
                    font-size: 12px !important;
                    font-weight: 600 !important;
                    text-decoration: none !important;
                }
                .gmail-email-body .crm-drive-chip::before {
                    content: '📎';
                    font-size: 13px;
                }
                .gmail-email-body blockquote,
                .gmail-email-body .gmail_quote {
                    margin: 8px 0 0 0;
                    padding-left: 12px;
                    border-left: 2px solid ${T.border};
                    color: ${T.textMuted};
                    font-size: 12px;
                }
            `}</style>

            {/* Gmail Thread Toolbar + Large Subject Header */}
            <div className="px-5 py-4 space-y-2.5" style={{ background: T.surface }}>
                {totalThreads > 1 && onBack && (
                    <button
                        type="button"
                        onClick={onBack}
                        className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer hover:underline"
                        style={{ color: T.primary }}
                    >
                        <AppIcon name="arrow_back" className="text-[15px]" />
                        Back to all {totalThreads} threads
                    </button>
                )}

                <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <h3 className="text-base font-extrabold break-words" style={{ color: T.textPrimary }}>
                            {thread?.subject || '(No subject)'}
                        </h3>
                        <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                            style={{ background: T.surfaceHigh, color: T.textSecondary }}
                        >
                            {messages.length} {messages.length === 1 ? 'email' : 'emails'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Stacked Messages Inside This Thread */}
            <div>
                {messages.map((msg, idx) => (
                    <EmailMessageItem
                        key={msg.id || `${thread?.key}-${idx}`}
                        email={msg}
                        defaultExpanded={idx === messages.length - 1}
                        onReply={onReply}
                    />
                ))}
            </div>

            {/* Bottom Gmail-style Reply Bar */}
            {onReply && lastMessage && (
                <div
                    className="px-5 py-3 flex items-center gap-2"
                    style={{ borderTop: `1px solid ${T.borderSubtle}`, background: T.surfaceRaised }}
                >
                    <button
                        type="button"
                        onClick={() => onReply(lastMessage)}
                        className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border text-xs font-bold cursor-pointer transition-colors"
                        style={{
                            background: T.surface,
                            borderColor: T.border,
                            color: T.textPrimary,
                        }}
                    >
                        <AppIcon name="reply" className="text-[15px]" style={{ color: T.primary }} />
                        Reply
                    </button>
                </div>
            )}
        </div>
    )
}
