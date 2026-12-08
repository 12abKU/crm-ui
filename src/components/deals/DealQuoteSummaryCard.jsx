import React, { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { computeGstSplit } from '../../utils/tallyGstUtils'
import { T } from '../../constants/theme'
import TallyConnectionBadge from './TallyConnectionBadge'
import BusyConnectionBadge from './BusyConnectionBadge'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'

/**
 * DealQuoteSummaryCard
 * Embedded into DealPanelOverview.jsx to show immediate itemized quote totals
 * and link directly to the full Quote Builder tab.
 * 
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function DealQuoteSummaryCard({ deal, onOpenQuoteBuilder }) {
    const [lineItems, setLineItems] = useState([])
    const [loading, setLoading] = useState(true)
    const [sellerGstin, setSellerGstin] = useState('')

    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)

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
                const api = isBusy ? busyAPI : tallyAPI
                const [itemsRes, configRes] = await Promise.allSettled([
                    api.getDealLineItems(deal.id),
                    api.getConfig(),
                ])

                if (!isMounted) return

                if (itemsRes.status === 'fulfilled') {
                    const items = itemsRes.value?.data || itemsRes.value || []
                    setLineItems(Array.isArray(items) ? items : [])
                }
                if (configRes.status === 'fulfilled') {
                    const config = configRes.value?.data || configRes.value || {}
                    setSellerGstin(config.companyGstin || '')
                }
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

    // Compute aggregated totals
    const buyerGstin = deal?.account?.gstin || ''
    let totalTaxable = 0
    let maxGstRate = 18.0

    lineItems.forEach(item => {
        const qty = Number(item.quantity) || 0
        const rate = Number(item.rate ?? item.unitPrice ?? 0)
        const discPct = Number(item.discountPercent) || 0
        const gross = qty * rate
        const discount = gross * (discPct / 100)
        totalTaxable += (gross - discount)
        if (item.taxRate || item.gstRate) {
            maxGstRate = Math.max(maxGstRate, Number(item.taxRate || item.gstRate))
        }
    })

    const taxSplit = computeGstSplit(sellerGstin, buyerGstin, totalTaxable, maxGstRate)

    const promptUpgrade = () => {
        const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
        triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
    }

    return (
        <div className="p-5 rounded-2xl border shadow-sm flex flex-col gap-4" style={{ background: T.surface, borderColor: T.border }}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="material-symbols-outlined text-[20px]" style={{ color: T.primary }}>receipt_long</span>
                    <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>Quotation & Line Items</h4>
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
                {onOpenQuoteBuilder && (
                    <button
                        type="button"
                        onClick={erpUnlocked ? onOpenQuoteBuilder : promptUpgrade}
                        className="flex items-center gap-1 text-xs font-bold transition cursor-pointer"
                        style={{ color: T.primary }}
                    >
                        <span>Manage Quote</span>
                        <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
                    </button>
                )}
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

                        <div className="p-2.5 rounded-xl border" style={{ background: 'rgba(16, 185, 129, 0.12)', borderColor: 'rgba(16, 185, 129, 0.35)' }}>
                            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#10b981' }}>Net Payable</p>
                            <p className="text-xs font-black mt-0.5" style={{ color: '#10b981' }}>₹{taxSplit.netPayable.toLocaleString('en-IN')}</p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
