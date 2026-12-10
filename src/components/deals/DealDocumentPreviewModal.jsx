import React, { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { T } from '../../constants/theme'
import dealDocumentsAPI from '../../api/dealDocuments'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'

const DOC_LABELS = {
    QUOTE: 'Quotation PDF',
    SALES_ORDER: 'Sales Order PDF',
    DELIVERY_NOTE: 'Delivery Challan PDF',
    SALES_INVOICE: 'Sales Tax Invoice PDF',
}

/**
 * Unified modal for previewing (authenticated PDF Blob in iframe), downloading,
 * and sending Deal Quotations / Sales Orders / Delivery Notes / Sales Tax Invoices
 * via Email (Gmail) and/or WhatsApp Business with strict subscription enforcement.
 */
export default function DealDocumentPreviewModal({
    isOpen,
    onClose,
    deal,
    docType = 'QUOTE',
    initialTab = 'preview',
    onSent,
}) {
    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)

    const pdfUnlocked = isFeatureUnlockedStrict(entitlements, 'pdfReports', role)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const isErpVoucher = docType !== 'QUOTE'

    const [activeView, setActiveView] = useState(initialTab) // 'preview' | 'send'
    const [loadingPdf, setLoadingPdf] = useState(false)
    const [pdfUrl, setPdfUrl] = useState(null)
    const [pdfFilename, setPdfFilename] = useState(`${docType}-${deal?.id || ''}.pdf`)
    const [pdfSource, setPdfSource] = useState('CRM_OPENPDF')
    const [pdfError, setPdfError] = useState(null)

    const [channels, setChannels] = useState(null)
    const [selectedChannel, setSelectedChannel] = useState('EMAIL') // 'EMAIL' | 'WHATSAPP' | 'BOTH'
    const [selectedContactId, setSelectedContactId] = useState('')
    const [toEmail, setToEmail] = useState('')
    const [phone, setPhone] = useState('')
    const [subject, setSubject] = useState('')
    const [message, setMessage] = useState('')
    const [templateName, setTemplateName] = useState('')
    const [sending, setSending] = useState(false)
    const [sendStatus, setSendStatus] = useState(null)
    const [sendError, setSendError] = useState(null)

    useEffect(() => {
        if (!isOpen || !deal?.id) return
        setActiveView(initialTab)
        setPdfError(null)
        setSendError(null)
        setSendStatus(null)

        if (!pdfUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'PDF & Excel Reports')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            onClose()
            return
        }
        if (isErpVoucher && !erpUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            onClose()
            return
        }

        let active = true
        let createdUrl = null

        const loadAll = async () => {
            setLoadingPdf(true)
            try {
                const res = await dealDocumentsAPI.getPdfBlob(deal.id, docType)
                if (!active) return
                const cd = res.headers?.['content-disposition'] || ''
                const match = cd.match(/filename="?([^"]+)"?/)
                if (match?.[1]) setPdfFilename(match[1])
                setPdfSource(res.headers?.['x-deal-document-source'] || 'CRM_OPENPDF')
                createdUrl = URL.createObjectURL(res.data)
                setPdfUrl(createdUrl)
            } catch (err) {
                if (!active) return
                let msg = err?.message || 'Unable to load PDF preview'
                if (err?.response?.data instanceof Blob) {
                    try {
                        const txt = await err.response.data.text()
                        const parsed = JSON.parse(txt)
                        msg = parsed?.message || msg
                    } catch (_) {}
                } else if (err?.response?.data?.message) {
                    msg = err.response.data.message
                }
                if (err?.response?.status === 402) {
                    triggerUpgradePrompt({ message: msg, reason: 'feature' })
                    onClose()
                    return
                }
                setPdfError(msg)
            } finally {
                if (active) setLoadingPdf(false)
            }

            try {
                const chRes = await dealDocumentsAPI.getChannels(deal.id)
                if (!active) return
                const ch = chRes?.data || {}
                setChannels(ch)

                const recips = Array.isArray(ch.recipients) ? ch.recipients : []
                if (recips.length > 0) {
                    const first = recips[0]
                    if (first.contactId) setSelectedContactId(String(first.contactId))
                    if (first.email) setToEmail(first.email)
                    if (first.phone) setPhone(first.phone)
                }

                const emailReady = ch.email?.licensed && ch.email?.configured
                const waReady = ch.whatsapp?.licensed && ch.whatsapp?.configured
                if (emailReady && waReady) {
                    setSelectedChannel('BOTH')
                } else if (waReady && !emailReady) {
                    setSelectedChannel('WHATSAPP')
                } else {
                    setSelectedChannel('EMAIL')
                }

                const label = DOC_LABELS[docType] || docType
                setSubject(`${label} for ${deal.title || 'Deal #' + deal.id}`)
                setMessage(`Dear Customer,\n\nPlease find attached ${label} for "${deal.title || 'Deal #' + deal.id}".`)
            } catch (_) {}
        }

        loadAll()
        return () => {
            active = false
            if (createdUrl) URL.revokeObjectURL(createdUrl)
        }
    }, [isOpen, deal?.id, docType, initialTab])

    if (!isOpen || !deal) return null

    const handleDownload = async (regenerate = false) => {
        try {
            const res = await dealDocumentsAPI.getPdfBlob(deal.id, docType, { download: true, regenerate })
            const url = URL.createObjectURL(res.data)
            const a = document.createElement('a')
            a.href = url
            a.download = pdfFilename
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (err) {
            setPdfError(err?.response?.data?.message || err?.message || 'Download failed')
        }
    }

    const handleRecipientPick = (e) => {
        const val = e.target.value
        setSelectedContactId(val)
        const recips = channels?.recipients || []
        const found = recips.find(r => String(r.contactId || '') === val)
        if (found) {
            if (found.email) setToEmail(found.email)
            if (found.phone) setPhone(found.phone)
        }
    }

    const handleChannelPick = (chKey) => {
        if (chKey === 'EMAIL' || chKey === 'BOTH') {
            if (!channels?.email?.licensed) {
                const meta = resolveFeatureMeta(entitlements, 'gmail', 'Gmail Integration')
                triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                return
            }
        }
        if (chKey === 'WHATSAPP' || chKey === 'BOTH') {
            if (!channels?.whatsapp?.licensed) {
                const meta = resolveFeatureMeta(entitlements, 'whatsapp', 'WhatsApp Business')
                triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                return
            }
        }
        setSelectedChannel(chKey)
    }

    const handleSend = async (e) => {
        e.preventDefault()
        setSending(true)
        setSendError(null)
        setSendStatus(null)
        try {
            const res = await dealDocumentsAPI.sendDocument(deal.id, docType, {
                channel: selectedChannel,
                contactId: selectedContactId ? Number(selectedContactId) : null,
                toEmail: toEmail.trim() || null,
                phone: phone.trim() || null,
                subject: subject.trim() || null,
                message: message.trim() || null,
                templateName: templateName.trim() || null,
            })
            const sentList = res?.data?.sentChannels || [selectedChannel]
            setSendStatus(`Sent ${res?.data?.filename || pdfFilename} via ${sentList.join(' & ')}!`)
            if (onSent) onSent(res?.data)
        } catch (err) {
            setSendError(err?.userMessage || err?.response?.data?.message || err?.message || 'Failed to send document')
        } finally {
            setSending(false)
        }
    }

    const emailLicensed = channels?.email?.licensed !== false
    const emailConfigured = Boolean(channels?.email?.configured)
    const waLicensed = channels?.whatsapp?.licensed !== false
    const waConfigured = Boolean(channels?.whatsapp?.configured)
    const bothConfigured = emailLicensed && emailConfigured && waLicensed && waConfigured

    return (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
                data-testid="deal-doc-preview-modal"
                className="w-full max-w-5xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: T.borderSubtle }}>
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: T.primaryDim, color: T.primary }}>
                            <span className="material-symbols-outlined text-[20px]">picture_as_pdf</span>
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-black truncate">{DOC_LABELS[docType] || docType}</h3>
                            <p className="text-[11px] truncate" style={{ color: T.textMuted }}>
                                {pdfFilename} · Source: {pdfSource === 'TALLY_TDL' ? 'TallyPrime TDL Export' : 'CRM Executive PDF'}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="inline-flex rounded-xl p-1 border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <button
                                type="button"
                                onClick={() => setActiveView('preview')}
                                className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition"
                                style={activeView === 'preview' ? { background: T.primary, color: '#fff' } : { color: T.textSecondary }}
                            >
                                Preview
                            </button>
                            <button
                                type="button"
                                data-testid="modal-switch-send-tab"
                                onClick={() => setActiveView('send')}
                                className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition"
                                style={activeView === 'send' ? { background: T.primary, color: '#fff' } : { color: T.textSecondary }}
                            >
                                Send to Account
                            </button>
                        </div>

                        <button
                            type="button"
                            data-testid="modal-download-pdf-btn"
                            onClick={() => handleDownload(false)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer hover:opacity-90"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        >
                            <span className="material-symbols-outlined text-[16px]">download</span>
                            Download
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                            style={{ color: T.textMuted }}
                            title="Close"
                        >
                            <span className="material-symbols-outlined text-[20px]">close</span>
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5">
                    {activeView === 'preview' ? (
                        loadingPdf ? (
                            <div className="h-[62vh] flex flex-col items-center justify-center gap-2 text-xs" style={{ color: T.textMuted }}>
                                <span className="material-symbols-outlined text-[30px] animate-spin" style={{ color: T.primary }}>sync</span>
                                <span>Rendering PDF document...</span>
                            </div>
                        ) : pdfError ? (
                            <div className="p-5 rounded-xl border text-xs" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                                {pdfError}
                            </div>
                        ) : pdfUrl ? (
                            <iframe
                                data-testid="deal-pdf-iframe"
                                src={pdfUrl}
                                title={pdfFilename}
                                className="w-full h-[65vh] rounded-xl border bg-white"
                                style={{ borderColor: T.borderSubtle }}
                            />
                        ) : null
                    ) : (
                        <form onSubmit={handleSend} className="max-w-2xl mx-auto flex flex-col gap-4">
                            {/* Channel Selector */}
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: T.textMuted }}>
                                    Choose Delivery Channel {bothConfigured ? '(Both Configured — Pick One or Both)' : ''}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    <button
                                        type="button"
                                        data-testid="channel-opt-email"
                                        onClick={() => handleChannelPick('EMAIL')}
                                        className="p-3 rounded-xl border text-left cursor-pointer transition flex items-center justify-between"
                                        style={{
                                            background: selectedChannel === 'EMAIL' ? T.primaryDim : T.surfaceRaised,
                                            borderColor: selectedChannel === 'EMAIL' ? T.primary : T.borderSubtle,
                                        }}
                                    >
                                        <div>
                                            <p className="text-xs font-black">Email (Gmail)</p>
                                            <p className="text-[10px]" style={{ color: T.textMuted }}>
                                                {!emailLicensed ? 'Plan Upgrade Required' : (emailConfigured ? channels?.email?.connectedEmail : 'Not Connected')}
                                            </p>
                                        </div>
                                        {!emailLicensed && <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">PRO</span>}
                                    </button>

                                    <button
                                        type="button"
                                        data-testid="channel-opt-whatsapp"
                                        onClick={() => handleChannelPick('WHATSAPP')}
                                        className="p-3 rounded-xl border text-left cursor-pointer transition flex items-center justify-between"
                                        style={{
                                            background: selectedChannel === 'WHATSAPP' ? 'rgba(16,185,129,0.12)' : T.surfaceRaised,
                                            borderColor: selectedChannel === 'WHATSAPP' ? '#10b981' : T.borderSubtle,
                                        }}
                                    >
                                        <div>
                                            <p className="text-xs font-black">WhatsApp</p>
                                            <p className="text-[10px]" style={{ color: T.textMuted }}>
                                                {!waLicensed ? 'Plan Upgrade Required' : (waConfigured ? 'Meta Cloud Connected' : 'Not Configured')}
                                            </p>
                                        </div>
                                        {!waLicensed && <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">PRO</span>}
                                    </button>

                                    {bothConfigured && (
                                        <button
                                            type="button"
                                            data-testid="channel-opt-both"
                                            onClick={() => handleChannelPick('BOTH')}
                                            className="p-3 rounded-xl border text-left cursor-pointer transition flex items-center justify-between"
                                            style={{
                                                background: selectedChannel === 'BOTH' ? T.primaryDim : T.surfaceRaised,
                                                borderColor: selectedChannel === 'BOTH' ? T.primary : T.borderSubtle,
                                            }}
                                        >
                                            <div>
                                                <p className="text-xs font-black">Both Channels</p>
                                                <p className="text-[10px]" style={{ color: T.textMuted }}>Email + WhatsApp PDF</p>
                                            </div>
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Suggested Contact Picker */}
                            {Array.isArray(channels?.recipients) && channels.recipients.length > 0 && (
                                <div>
                                    <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>
                                        Account Contact
                                    </label>
                                    <select
                                        value={selectedContactId}
                                        onChange={handleRecipientPick}
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        <option value="">-- Custom Recipient --</option>
                                        {channels.recipients.map((r, i) => (
                                            <option key={r.contactId || `acct-${i}`} value={r.contactId || ''}>
                                                {r.name} {r.email ? `· ${r.email}` : ''} {r.phone ? `· ${r.phone}` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {(selectedChannel === 'EMAIL' || selectedChannel === 'BOTH') && (
                                <>
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Recipient Email</label>
                                        <input
                                            type="email"
                                            required={selectedChannel === 'EMAIL' || selectedChannel === 'BOTH'}
                                            value={toEmail}
                                            onChange={e => setToEmail(e.target.value)}
                                            placeholder="buyer@company.com"
                                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Email Subject</label>
                                        <input
                                            type="text"
                                            value={subject}
                                            onChange={e => setSubject(e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                </>
                            )}

                            {(selectedChannel === 'WHATSAPP' || selectedChannel === 'BOTH') && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>WhatsApp Phone (with country code)</label>
                                        <input
                                            type="text"
                                            required={selectedChannel === 'WHATSAPP' || selectedChannel === 'BOTH'}
                                            value={phone}
                                            onChange={e => setPhone(e.target.value)}
                                            placeholder="9198XXXXXXXX"
                                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Template Name (Optional if outside 24h)</label>
                                        <input
                                            type="text"
                                            value={templateName}
                                            onChange={e => setTemplateName(e.target.value)}
                                            placeholder="e.g. invoice_document_alert"
                                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="block text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>Message / Caption</label>
                                <textarea
                                    rows={3}
                                    value={message}
                                    onChange={e => setMessage(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>

                            {sendError && (
                                <div className="p-3 rounded-xl border text-xs" style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}>
                                    {sendError}
                                </div>
                            )}
                            {sendStatus && (
                                <div className="p-3 rounded-xl border text-xs font-bold" style={{ background: T.successDim, borderColor: T.success + '40', color: T.success }}>
                                    {sendStatus}
                                </div>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setActiveView('preview')}
                                    className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                >
                                    Back to PDF
                                </button>
                                <button
                                    type="submit"
                                    data-testid="modal-send-submit-btn"
                                    disabled={sending}
                                    className="px-5 py-2 rounded-xl text-white text-xs font-black cursor-pointer disabled:opacity-50"
                                    style={{ background: T.primary }}
                                >
                                    {sending ? 'Sending PDF...' : `Send ${pdfFilename}`}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    )
}
