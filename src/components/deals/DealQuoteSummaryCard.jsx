import React, { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { computeMixedQuoteSummary } from '../../utils/tallyGstUtils'
import { T } from '../../constants/theme'
import TallyConnectionBadge from './TallyConnectionBadge'
import BusyConnectionBadge from './BusyConnectionBadge'
import DealDocumentPreviewModal from './DealDocumentPreviewModal'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'

const QUOTE_STATUS_STYLE = {
    DRAFT: { label: 'Draft', bg: 'rgba(148,163,184,0.14)', border: 'rgba(148,163,184,0.35)', color: '#64748b' },
    SENT: { label: 'Sent to Customer', bg: 'rgba(14,165,233,0.12)', border: 'rgba(14,165,233,0.35)', color: '#0284c7' },
    REVISION_REQUESTED: { label: 'Revision Requested', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.35)', color: '#d97706' },
    APPROVED: { label: 'Approved', bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.35)', color: '#059669' },
}

export default function DealQuoteSummaryCard({ deal, onOpenQuoteBuilder, onDealUpdated }) {
    const [lineItems, setLineItems] = useState([])
    const [loading, setLoading] = useState(true)
    const [sellerGstin, setSellerGstin] = useState('')
    const [quoteMeta, setQuoteMeta] = useState({ quoteVersion: 1, quoteStatus: 'DRAFT', quoteApprovedBy: null })
    const [docModal, setDocModal] = useState({ isOpen: false, initialTab: 'preview' })

    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const pdfUnlocked = isFeatureUnlockedStrict(entitlements, 'pdfReports', role)

    const activeErp = useSelector(state => state.deals?.activeErp || 'NONE')
    const effectiveErp = (deal?.activeErp || deal?.erpProvider || (activeErp !== 'NONE' ? activeErp : (deal?.busySyncStatus && deal.busySyncStatus !== 'NONE' ? 'BUSY_ERP' : (deal?.tallySyncStatus && deal.tallySyncStatus !== 'NONE' ? 'TALLY_PRIME' : 'NONE')))).toUpperCase()

    const isBusy = effectiveErp === 'BUSY_ERP'
    const isTally = effectiveErp === 'TALLY_PRIME'

    useEffect(() => {
        if (!deal?.id || !erpUnlocked) {
            setLoading(false)
            return
        }
        let isMounted = true
        const fetchSummary = async () => {
            if (!deal?.id || !erpUnlocked) return
            setLoading(true)
            try {
                const summaryRes = await tallyAPI.getDealQuoteSummary(deal.id)
                if (!isMounted) return
                const sum = summaryRes?.data || summaryRes || {}
                if (Array.isArray(sum.lineItems)) {
                    setLineItems(sum.lineItems)
                } else {
                    const fallback = await (isBusy ? busyAPI : tallyAPI).getDealLineItems(deal.id)
                    if (isMounted) setLineItems(Array.isArray(fallback?.data || fallback) ? (fallback?.data || fallback) : [])
                }
                if (sum.sellerGstin) setSellerGstin(sum.sellerGstin)
                setQuoteMeta({
                    quoteVersion: sum.quoteVersion || deal?.quoteVersion || 1,
                    quoteStatus: sum.quoteStatus || deal?.quoteStatus || 'DRAFT',
                    quoteApprovedBy: sum.quoteApprovedBy || deal?.quoteApprovedBy || null,
                })
            } catch (err) {
                console.error('Error fetching quote summary:', err)
            } finally {
                if (isMounted) setLoading(false)
            }
        }

        fetchSummary()

        const handleQuoteSaved = (e) => {
            if (e?.detail?.dealId === deal?.id) {
                fetchSummary()
            }
        }
        window.addEventListener('crm-quote-saved', handleQuoteSaved)

        return () => {
            isMounted = false
            window.removeEventListener('crm-quote-saved', handleQuoteSaved)
        }
    }, [deal?.id, erpUnlocked, isBusy])

    // Compute aggregated totals line-by-line (handles mixed GST rates accurately)
    const buyerGstin = deal?.account?.gstin || ''
    const taxSplit = computeMixedQuoteSummary(sellerGstin, buyerGstin, lineItems)
    const totalTaxable = taxSplit.totalTaxable

    const promptUpgrade = () => {
        const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
        triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
    }

    const qBadge = QUOTE_STATUS_STYLE[String(quoteMeta.quoteStatus || 'DRAFT').toUpperCase()] || QUOTE_STATUS_STYLE.DRAFT

    const openQuoteDoc = (initialTab = 'preview') => {
        if (!pdfUnlocked) {
            const meta = resolveFeatureMeta(entitlements, 'pdfReports', 'PDF & Excel Reports')
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        setDocModal({ isOpen: true, initialTab })
    }

    return (
        <div className="p-5 rounded-2xl border shadow-sm flex flex-col gap-3.5 transition-all" style={{ background: T.surface, borderColor: T.border }}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: T.primaryDim, color: T.primary }}>
                        <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                    </div>
                    <h4 className="text-sm font-bold tracking-tight" style={{ color: T.textPrimary }}>Quotation & Line Items</h4>
                    {lineItems.length > 0 && (
                        <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border"
                            style={{ background: qBadge.bg, borderColor: qBadge.border, color: qBadge.color }}
                        >
                            v{quoteMeta.quoteVersion || 1} · {qBadge.label}
                        </span>
                    )}
                    {erpUnlocked ? (
                        isBusy ? <BusyConnectionBadge /> : (isTally ? <TallyConnectionBadge /> : null)
                    ) : (
                        <button
                            type="button"
                            onClick={promptUpgrade}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase cursor-pointer"
                            style={{ background: T.warningDim, color: T.warning }}
                        >
                            <span className="material-symbols-outlined text-[12px]">lock</span>
                            PRO
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    {erpUnlocked && lineItems.length > 0 && (
                        <div className="inline-flex items-center rounded-lg border overflow-hidden" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <button
                                type="button"
                                onClick={() => openQuoteDoc('preview')}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold transition hover:opacity-80 cursor-pointer"
                                style={{ color: T.textSecondary }}
                                title="Preview Quotation PDF"
                            >
                                <span className="material-symbols-outlined text-[13px]">picture_as_pdf</span>
                                PDF
                            </button>
                            <span className="w-px h-3.5" style={{ background: T.borderSubtle }} />
                            <button
                                type="button"
                                onClick={() => openQuoteDoc('send')}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold transition hover:opacity-80 cursor-pointer"
                                style={{ color: T.primary }}
                                title="Send Quote via Email or WhatsApp"
                            >
                                <span className="material-symbols-outlined text-[13px]">send</span>
                                Send
                            </button>
                        </div>
                    )}
                    {onOpenQuoteBuilder && (
                        <button
                            type="button"
                            onClick={erpUnlocked ? onOpenQuoteBuilder : promptUpgrade}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer hover:opacity-90"
                            style={{ background: T.primaryDim, color: T.primary }}
                        >
                            <span>Manage Quote</span>
                            <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
                        </button>
                    )}
                </div>
            </div>

            {!erpUnlocked ? (
                <button
                    type="button"
                    onClick={promptUpgrade}
                    className="py-3 px-4 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer hover:opacity-90"
                    style={{ background: T.surfaceRaised, borderColor: T.border }}
                >
                    <p className="text-xs" style={{ color: T.textMuted }}>
                        Upgrade your plan to build itemized quotes with GST & live Tally/BUSY stock sync.
                    </p>
                    <span className="text-xs font-bold shrink-0" style={{ color: T.warning }}>Upgrade</span>
                </button>
            ) : loading ? (
                <div className="py-4 text-center text-xs" style={{ color: T.textMuted }}>Loading quote summary...</div>
            ) : lineItems.length === 0 ? (
                <div className="py-4 text-center flex flex-col items-center justify-center gap-2">
                    <p className="text-xs" style={{ color: T.textMuted }}>No line items added yet for this deal.</p>
                    {onOpenQuoteBuilder && (
                        <button
                            type="button"
                            onClick={onOpenQuoteBuilder}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer"
                            style={{ background: T.primaryDim, color: T.primary }}
                        >
                            + Build Quote with Live Stock
                        </button>
                    )}
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between text-xs" style={{ color: T.textSecondary }}>
                        <span>Items ({lineItems.length}):</span>
                        <span className="font-semibold" style={{ color: T.textPrimary }}>
                            {lineItems.map(i => i.itemName || i.productName).filter(Boolean).join(', ') || `${lineItems.length} items`}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                        <div className="p-2.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Taxable</p>
                            <p className="text-xs font-black mt-0.5" style={{ color: T.textPrimary }}>
                                ₹{taxSplit.exactGross > 0 ? (totalTaxable).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00'}
                            </p>
                        </div>

                        <div className="p-2.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                {taxSplit.isIntrastate ? 'CGST + SGST' : 'IGST'}
                            </p>
                            <p className="text-xs font-black mt-0.5" style={{ color: T.primary }}>
                                ₹{taxSplit.totalGst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </p>
                        </div>

                        <div className="p-2.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Round-off</p>
                            <p className="text-xs font-black mt-0.5" style={{ color: T.textSecondary }}>
                                {taxSplit.roundOff >= 0 ? `+₹${taxSplit.roundOff.toFixed(2)}` : `-₹${Math.abs(taxSplit.roundOff).toFixed(2)}`}
                            </p>
                        </div>

                        <div className="p-2.5 rounded-xl border" style={{ background: 'rgba(16, 185, 129, 0.10)', borderColor: 'rgba(16, 185, 129, 0.28)' }}>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#059669' }}>Net Payable</p>
                            <p className="text-xs font-black mt-0.5" style={{ color: '#059669' }}>₹{taxSplit.netPayable.toLocaleString('en-IN')}</p>
                        </div>
                    </div>
                </div>
            )}

            <DealDocumentPreviewModal
                isOpen={docModal.isOpen}
                onClose={() => setDocModal(prev => ({ ...prev, isOpen: false }))}
                deal={deal}
                docType="QUOTE"
                initialTab={docModal.initialTab}
                onSent={() => {
                    window.dispatchEvent(new CustomEvent('crm-quote-saved', { detail: { dealId: deal?.id } }))
                    if (onDealUpdated) onDealUpdated()
                }}
            />
        </div>
    )
}
