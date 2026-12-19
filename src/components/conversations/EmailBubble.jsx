import { useState } from 'react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import api from '../../api'
import {
    decodeHtml,
    formatEmailDate,
    formatFileSize,
    parseEmailSender,
    sanitizeEmailHtml,
    splitPlainTextQuote,
    stripHtml,
} from './conversationUtils'
import AppIcon from '../ui/AppIcon'

export default function EmailBubble({ email, onReply }) {
    const [expanded, setExpanded] = useState(false)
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

    const mainPlainText = isHtml ? stripHtml(htmlParts.mainHtml) : plainMain
    const snippetText = stripHtml(email.snippet || '') || mainPlainText
    const preview = snippetText
        ? snippetText.slice(0, 180) + (snippetText.length > 180 ? '...' : '')
        : ''

    const attachments = Array.isArray(email.attachments) ? email.attachments : []
    const isForwarded = /^fwd?:/i.test((email.subject || '').trim())
    const hasExpandableBody = Boolean(
        (isHtml && ((mainPlainText.length > 180) || /<a |<img |<table|<ul|<ol/i.test(htmlParts.mainHtml) || htmlParts.quotedHtml)) ||
        (!isHtml && (plainMain.length > 180 || plainQuoted))
    )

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
        <div className={`flex gap-2.5 mb-4 px-1 ${isReceived ? 'flex-row' : 'flex-row-reverse'}`}>
            <style>{`
                .gmail-bubble-body a {
                    color: ${T.primary};
                    text-decoration: underline;
                }
                .gmail-bubble-body a.crm-drive-chip,
                .gmail-bubble-body .crm-drive-chip {
                    display: inline-flex !important;
                    align-items: center !important;
                    gap: 6px !important;
                    padding: 5px 10px !important;
                    margin-top: 6px !important;
                    border-radius: 9px !important;
                    background: ${T.surfaceRaised} !important;
                    border: 1px solid ${T.border} !important;
                    color: ${T.textPrimary} !important;
                    font-size: 11.5px !important;
                    font-weight: 600 !important;
                    text-decoration: none !important;
                }
                .gmail-bubble-body .crm-drive-chip::before {
                    content: '📎';
                    font-size: 12px;
                }
                .gmail-bubble-body blockquote,
                .gmail-bubble-body .gmail_quote {
                    margin: 6px 0 0 0;
                    padding-left: 10px;
                    border-left: 2px solid ${T.border};
                    color: ${T.textMuted};
                    font-size: 12px;
                }
            `}</style>

            {/* Avatar */}
            <div
                className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-[12px] shrink-0 mt-1"
                style={{
                    background: isReceived ? T.secondaryDim : T.primaryDim,
                    color: isReceived ? T.secondary : T.primary,
                }}
            >
                {initial}
            </div>

            {/* Bubble Column */}
            <div className={`flex flex-col max-w-[72%] min-w-0 ${isReceived ? 'items-start' : 'items-end'}`}>
                {/* Sender & Time */}
                <div className="flex items-center gap-2 mb-1 px-1 flex-wrap">
                    <span className="text-[12px] font-bold" style={{ color: T.textPrimary }}>
                        {sender.name}
                    </span>
                    <span className="text-[11px]" style={{ color: T.textMuted }}>
                        {formatEmailDate(email.date, email.timestamp)}
                    </span>
                    {isForwarded && (
                        <span
                            className="text-[10px] font-bold px-1.5 py-0.2 rounded"
                            style={{ background: T.surfaceHigh, color: T.textMuted }}
                        >
                            Forwarded
                        </span>
                    )}
                </div>

                {/* Message Bubble */}
                <div
                    className="px-4 py-2.5 max-w-full space-y-2"
                    style={{
                        background: isReceived ? T.surface : T.primaryDim,
                        border: `1px solid ${isReceived ? T.border : T.primary + '35'}`,
                        borderRadius: isReceived ? '4px 16px 16px 16px' : '16px 4px 16px 16px',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                    }}
                >
                    {expanded ? (
                        isHtml && htmlParts.mainHtml ? (
                            <div className="space-y-2">
                                <div
                                    className="gmail-bubble-body text-[13px] leading-relaxed select-text overflow-x-auto"
                                    style={{ color: isReceived ? T.textPrimary : T.primaryText, wordBreak: 'break-word' }}
                                    dangerouslySetInnerHTML={{ __html: htmlParts.mainHtml }}
                                />
                                {htmlParts.quotedHtml && (
                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => setShowQuoted((v) => !v)}
                                            className="inline-flex items-center px-2 py-0.5 rounded border text-[10.5px] font-bold cursor-pointer"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textMuted }}
                                        >
                                            {showQuoted ? 'Hide quoted' : '•••'}
                                        </button>
                                        {showQuoted && (
                                            <div
                                                className="gmail-bubble-body mt-2 pl-2.5 border-l-2 text-xs overflow-x-auto select-text"
                                                style={{ borderColor: T.border, color: T.textMuted, wordBreak: 'break-word' }}
                                                dangerouslySetInnerHTML={{ __html: htmlParts.quotedHtml }}
                                            />
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <p
                                    className="text-[13px] leading-relaxed whitespace-pre-wrap select-text"
                                    style={{ color: isReceived ? T.textPrimary : T.primaryText, wordBreak: 'break-word' }}
                                >
                                    {plainMain || preview || '(No text content)'}
                                </p>
                                {plainQuoted && (
                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => setShowQuoted((v) => !v)}
                                            className="inline-flex items-center px-2 py-0.5 rounded border text-[10.5px] font-bold cursor-pointer"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textMuted }}
                                        >
                                            {showQuoted ? 'Hide quoted' : '•••'}
                                        </button>
                                        {showQuoted && (
                                            <div
                                                className="mt-2 pl-2.5 border-l-2 text-xs whitespace-pre-wrap select-text"
                                                style={{ borderColor: T.border, color: T.textMuted, wordBreak: 'break-word' }}
                                            >
                                                {plainQuoted}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )
                    ) : preview ? (
                        <p
                            className="text-[13px] leading-relaxed"
                            style={{
                                color: isReceived ? T.textPrimary : T.primaryText,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                            }}
                        >
                            {preview}
                        </p>
                    ) : (
                        <p className="text-xs italic" style={{ color: T.textMuted }}>
                            (Attachment / no message text)
                        </p>
                    )}

                    {/* Attached Files */}
                    {attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {attachments.map((att) => (
                                <button
                                    key={att.attachmentId}
                                    type="button"
                                    onClick={() => handleDownloadAttachment(att)}
                                    disabled={downloadingId === att.attachmentId}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                                    style={{
                                        background: T.surfaceRaised,
                                        borderColor: T.border,
                                        color: T.textPrimary,
                                    }}
                                >
                                    <AppIcon name="description" className="text-[13px]" style={{ color: T.primary }} />
                                    <span className="truncate max-w-[180px]">{att.filename || 'Attachment'}</span>
                                    {att.size > 0 && (
                                        <span className="text-[10px]" style={{ color: T.textMuted }}>
                                            ({formatFileSize(att.size)})
                                        </span>
                                    )}
                                    <AppIcon
                                        name={downloadingId === att.attachmentId ? 'hourglass_empty' : 'download'}
                                        className="text-[12px]"
                                        style={{ color: T.primary }}
                                    />
                                </button>
                            ))}
                        </div>
                    )}

                    {hasExpandableBody && (
                        <button
                            type="button"
                            onClick={() => {
                                if (window.getSelection()?.toString().length > 0) return
                                setExpanded((v) => !v)
                            }}
                            className="flex items-center gap-1 pt-0.5 text-[11px] font-semibold cursor-pointer"
                            style={{ color: isReceived ? T.textMuted : T.primary }}
                        >
                            <AppIcon name={expanded ? 'expand_less' : 'expand_more'} className="text-[14px]" />
                            <span>{expanded ? 'Show less' : 'Show full email'}</span>
                        </button>
                    )}
                </div>

                {/* Reply button */}
                {isReceived && onReply && (
                    <button
                        type="button"
                        onClick={onReply}
                        className="flex items-center gap-1 mt-1 px-2 py-0.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer"
                        style={{ color: T.textMuted, background: 'transparent' }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.background = T.primaryDim
                            e.currentTarget.style.color = T.primary
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'transparent'
                            e.currentTarget.style.color = T.textMuted
                        }}
                    >
                        <AppIcon name="reply" style={{ fontSize: 13 }} />
                        Reply
                    </button>
                )}
            </div>
        </div>
    )
}
