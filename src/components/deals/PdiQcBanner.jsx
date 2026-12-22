import { useState } from 'react'
import toast from 'react-hot-toast'
import manufacturingAPI from '../../api/manufacturing'
import { T } from '../../constants/theme'
import AppIcon from '../ui/AppIcon'

/**
 * Compact Pre-Dispatch Inspection (PDI) QC gate indicator and quick-pass bar
 * shared across TallyFulfillmentStepper and BusyFulfillmentStepper.
 */
export default function PdiQcBanner({ deal, samplingUnlocked = false, onQcUpdated }) {
    const [busy, setBusy] = useState(false)
    const status = String(deal?.pdiQcStatus || 'NOT_REQUIRED').toUpperCase()

    if (status === 'NOT_REQUIRED' && !samplingUnlocked) return null
    if (status === 'NOT_REQUIRED') return null

    const palette = {
        PASSED: { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.32)', color: '#059669', icon: 'verified_user', title: 'PDI Quality Gate Passed' },
        FAILED: { bg: T.errorDim, border: T.error + '45', color: T.error, icon: 'error', title: 'Dispatch & Invoicing Blocked: PDI QC Failed' },
        PENDING: { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.35)', color: '#d97706', icon: 'warning', title: 'Dispatch & Invoicing Blocked: Pre-Dispatch QC Pending' },
    }[status]

    if (!palette) return null

    const quickApprove = async () => {
        if (!deal?.id) return
        setBusy(true)
        try {
            await manufacturingAPI.updateDealPdiQc(deal.id, {
                pdiQcStatus: 'PASSED',
                pdiQcNotes: deal.pdiQcNotes || 'Cleared from ERP Fulfillment Stepper',
            })
            toast.success('Pre-Dispatch QC marked as PASSED')
            if (onQcUpdated) onQcUpdated()
        } catch (err) {
            toast.error(err?.userMessage || 'Failed to update PDI QC status')
        } finally {
            setBusy(false)
        }
    }

    return (
        <div
            className="p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2.5"
            style={{ background: palette.bg, borderColor: palette.border, color: palette.color }}
            data-testid="stepper-pdi-qc-banner"
        >
            <div className="flex items-start gap-2 min-w-0 flex-1">
                <AppIcon name={palette.icon} className="text-[17px] shrink-0 mt-0.5" />
                <div className="min-w-0">
                    <p className="font-bold">{palette.title}</p>
                    {deal?.pdiQcNotes && (
                        <p className="text-[11px] opacity-90 mt-0.5">{deal.pdiQcNotes}</p>
                    )}
                </div>
            </div>
            {(status === 'PENDING' || status === 'FAILED') && samplingUnlocked && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={quickApprove}
                    className="px-3 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ background: '#059669' }}
                >
                    {busy ? 'Clearing...' : 'Mark PDI Passed'}
                </button>
            )}
        </div>
    )
}
