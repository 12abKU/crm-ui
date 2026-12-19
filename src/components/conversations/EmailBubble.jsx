import { useState } from 'react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import api from '../../api'
import {
    decodeHtml,
    formatEmailDate,
    formatFileSize,
    sanitizeEmailHtml,
    splitPlainTextQuote,
    stripHtml,
} from './conversationUtils'
import AppIcon from '../ui/AppIcon'

function parseSender(email) {
    const rawFrom = email?.from || ''
    if (!email?.received) {
        return { name: 'You', address: rawFrom }
    }
    const match = rawFrom.match(/^(.*?)\s*<([^>]+)>$/)
    if (match) {
        const cleanName = match[1].replace(/^["']|["']$/g, '').trim()
        return { name: cleanName || match[2], address: match[2] }
    }
    return { name: rawFrom || 'Contact', address: rawFrom }
}

function EmailMessageRow({ email, defaultExpanded, onReply }) {
    const [expanded, setExpanded] = useState(defaultExpanded)
    const [showQuoted, setShowQuoted] = useState(false)
    const [downloadingId, setDownloadingId] = useState(null)

    const isReceived = email.received
    const sender = parseSender(email)
    const initial = (sender.name || '?').charAt(0).toUpperCase()
    const rawBody = email.body || ''
    const isHtml = /<[a-z][\s\S]*>/i.test(rawBody)
    const safeHtml = isHtml ? sanitizeEmailHtml(rawBody) : ''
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
            className="transition-colors"
            style={{
                borderTop: `1px solid ${T.borderSubtle}`,
                background: expanded ? T.surface : 'transparent',
            }}
        >
            {/* Message Header Row */}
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
                className="w-full px-4 py-3 flex items-start gap-3 text-left cursor-pointer hover:opacity-95"
            >
                <div
                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5"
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
                            {sender.address && sender.address !== sender.name && (
                                <span className="text-[11px] truncate hidden sm:inline" style={{ color: T.textMuted }}>
                                    &lt;{sender.address}&gt;
                                </span>
                            )}
                            <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide"
                                style={{
                                    background: isReceived ? 'rgba(16,185,129,0.12)' : T.primaryDim,
                                    color: isReceived ? '#10B981' : T.primary,
                                }}
                            >
                                {isReceived ? 'Received' : 'Sent'}
                            </span>
                            {attachments.length > 0 && (
                                <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                    style={{ background: T.surfaceHigh, color: T.textSecondary }}
                                >
                                    <AppIcon name="attach_file" className="text-[12px]" />
                                    {attachments.length}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-medium" style={{ color: T.textMuted }}>
                                {formatEmailDate(email.date, email.timestamp)}
                            </span>
                            {onReply && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        onReply(email)
                                    }}
                                    title="Reply to this email"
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
                                    <AppIcon name="reply" className="text-[15px]" />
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
                            to {email.to || (isReceived ? 'you' : 'recipient')}
                        </p>
                    ) : (
                        <p className="text-xs mt-1 truncate" style={{ color: T.textSecondary }}>
                            {preview}
                        </p>
                    )}
                </div>
            </div>

            {/* Expanded Body */}
            {expanded && (
                <div className="px-4 pb-4 pl-[58px] space-y-3">
                    {isHtml && safeHtml ? (
                        <div
                            className="gmail-email-body text-[13px] leading-relaxed overflow-x-auto select-text"
                            style={{ color: T.textPrimary, wordBreak: 'break-word' }}
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                        />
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
                                        title={showQuoted ? 'Hide quoted text' : 'Show quoted text'}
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

                    {/* Real MIME Attachments */}
                    {attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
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

export default function EmailThreadCard({ thread, isLatestThread = false, onReply }) {
    const messages = thread?.messages || []
    const lastMessage = messages[messages.length - 1]
    const [collapsed, setCollapsed] = useState(false)

    return (
        <div
            className="rounded-2xl border overflow-hidden mb-4 shadow-xs"
            style={{ background: T.surface, borderColor: T.border }}
        >
            <style>{`
                .gmail-email-body a {
                    color: ${T.primary};
                    text-decoration: underline;
                }
                .gmail-email-body img {
                    max-width: 100%;
                    height: auto;
                }
                .gmail-email-body img[src^="cid:"] {
                    display: none !important;
                }
                .gmail-email-body .gmail_chip,
                .gmail-email-body .gmail_drive_chip {
                    display: inline-flex !important;
                    align-items: center !important;
                    gap: 8px !important;
                    width: auto !important;
                    max-width: 100% !important;
                    height: auto !important;
                    padding: 6px 12px !important;
                    margin-top: 8px !important;
                    border-radius: 10px !important;
                    background: ${T.surfaceRaised} !important;
                    border: 1px solid ${T.border} !important;
                    color: ${T.textPrimary} !important;
                    font-size: 12px !important;
                    font-weight: 600 !important;
                    text-decoration: none !important;
                }
                .gmail-email-body .gmail_chip *,
                .gmail-email-body .gmail_drive_chip * {
                    color: ${T.textPrimary} !important;
                    background: transparent !important;
                }
                .gmail-email-body .gmail_chip img,
                .gmail-email-body .gmail_drive_chip img {
                    width: 16px !important;
                    height: 16px !important;
                    object-fit: contain !important;
                    flex-shrink: 0 !important;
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

            {/* Subject Thread Header */}
            <div
                className="px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                style={{ background: T.surfaceRaised }}
                onClick={() => setCollapsed((v) => !v)}
            >
                <div className="flex items-center gap-2.5 min-w-0">
                    <AppIcon name="mail" className="text-[16px] shrink-0" style={{ color: T.primary }} />
                    <h4 className="text-[13px] font-extrabold truncate" style={{ color: T.textPrimary }}>
                        {thread.subject || '(No subject)'}
                    </h4>
                    <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                        style={{ background: T.surfaceHigh, color: T.textSecondary }}
                    >
                        {messages.length} {messages.length === 1 ? 'email' : 'emails'}
                    </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-medium hidden sm:inline" style={{ color: T.textMuted }}>
                        {formatEmailDate(lastMessage?.date, lastMessage?.timestamp)}
                    </span>
                    {onReply && lastMessage && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation()
                                onReply(lastMessage)
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors"
                            style={{ background: T.primaryDim, color: T.primary }}
                        >
                            <AppIcon name="reply" className="text-[13px]" />
                            Reply
                        </button>
                    )}
                    <AppIcon
                        name={collapsed ? 'expand_more' : 'expand_less'}
                        className="text-[16px]"
                        style={{ color: T.textMuted }}
                    />
                </div>
            </div>

            {/* Messages in Thread */}
            {!collapsed && (
                <div>
                    {messages.map((msg, idx) => (
                        <EmailMessageRow
                            key={msg.id || `${thread.key}-${idx}`}
                            email={msg}
                            defaultExpanded={
                                isLatestThread
                                    ? idx === messages.length - 1
                                    : messages.length === 1
                            }
                            onReply={onReply}
                        />
                    ))}
                </div>
            )}
        </div>
    )
}
