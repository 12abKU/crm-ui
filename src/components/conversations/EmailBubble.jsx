import { useState } from 'react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import api from '../../api'
import {
    decodeHtml,
    formatEmailDate,
    formatFileSize,
    normalizeSubject,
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

    const snippetText =
        stripHtml(email.snippet || '') ||
        stripHtml(plainMain || htmlParts.mainHtml || rawBody)
    const preview = snippetText
        ? snippetText.slice(0, 180) + (snippetText.length > 180 ? '...' : '')
        : '(No text content)'

    const attachments = Array.isArray(email.attachments) ? email.attachments : []
    const displaySubject = normalizeSubject(email.subject) || email.subject?.trim() || ''
    const hasExpandableBody = Boolean(
        (isHtml && (htmlParts.mainHtml || htmlParts.quotedHtml)) ||
        (!isHtml && (plainMain.length > 180 || plainQuoted || rawBody.trim().length > 0))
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
        <div className={`flex gap-2.5 mb-5 ${isReceived ? 'flex-row' : 'flex-row-reverse'}`}>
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
                    background: ${T.surface} !important;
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
            <div className={`flex flex-col max-w-[75%] min-w-0 ${isReceived ? 'items-start' : 'items-end'}`}>
                {/* Sender & Readable Timestamp */}
                <div className="flex items-center gap-2 mb-1 px-1 flex-wrap">
                    <p className="text-[12px] font-bold" style={{ color: T.textPrimary }}>
                        {sender.name}
                    </p>
                    <p className="text-[11px]" style={{ color: T.textMuted }}>
                        {formatEmailDate(email.date, email.timestamp)}
                    </p>
                </div>

                {/* Gmail Bubble Card */}
                <div
                    className="overflow-hidden max-w-full"
                    style={{
                        background: isReceived ? T.surfaceRaised : T.primaryDim,
                        border: `1px solid ${isReceived ? T.border : T.primary + '35'}`,
                        borderRadius: isReceived ? '4px 16px 16px 16px' : '16px 4px 16px 16px',
                    }}
                >
                    {/* Crisp Subject Header Strip inside Bubble */}
                    <div
                        className="px-4 py-2 flex items-center justify-between gap-2"
                        style={{
                            borderBottom: `1px solid ${isReceived ? T.borderSubtle : T.primary + '22'}`,
                            background: isReceived ? T.surface : `${T.primary}12`,
                        }}
                    >
                        <div className="flex items-center gap-1.5 min-w-0">
                            <AppIcon
                                name="mail"
                                className="text-[13px] shrink-0"
                                style={{ color: isReceived ? T.textMuted : T.primary }}
                            />
                            <span
                                className="text-[11.5px] font-bold truncate"
                                style={{ color: isReceived ? T.textPrimary : T.primaryText }}
                            >
                                {displaySubject || '(No subject)'}
                            </span>
                        </div>
                        {attachments.length > 0 && (
                            <span
                                className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0"
                                style={{ background: T.surfaceHigh, color: T.textSecondary }}
                            >
                                <AppIcon name="attach_file" className="text-[11px]" />
                                {attachments.length}
                            </span>
                        )}
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2">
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
                                                style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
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
                                        {plainMain || preview}
                                    </p>
                                    {plainQuoted && (
                                        <div>
                                            <button
                                                type="button"
                                                onClick={() => setShowQuoted((v) => !v)}
                                                className="inline-flex items-center px-2 py-0.5 rounded border text-[10.5px] font-bold cursor-pointer"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textMuted }}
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
                        ) : (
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
                        )}

                        {/* Attached Files */}
                        {attachments.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                {attachments.map((att) => (
                                    <button
                                        key={att.attachmentId}
                                        type="button"
                                        onClick={() => handleDownloadAttachment(att)}
                                        disabled={downloadingId === att.attachmentId}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                                        style={{
                                            background: T.surface,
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

                        {/* Expand / Collapse */}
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
                </div>

                {/* Reply button */}
                {isReceived && onReply && (
                    <button
                        type="button"
                        onClick={onReply}
                        className="flex items-center gap-1 mt-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer"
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
