import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { T } from '../../constants/theme'
import { usePipelineStages } from '../../hooks/usePipelineStages'
import { useSelector } from 'react-redux'
import api from '../../api'
import { extractApiErrorMessage } from '../../api'
import LostDealReasonModal from '../deals/LostDealReasonModal'
import DocumentList from '../../pages/DocumentList'
import LeadInfoCard from '../deals/LeadInfoCard'
import CustomFieldsDisplay from '../CustomFieldsDisplay'
import TallyFulfillmentStepper from '../deals/TallyFulfillmentStepper'
import BusyFulfillmentStepper from '../deals/BusyFulfillmentStepper'
import DealQuoteSummaryCard from '../deals/DealQuoteSummaryCard'
import { isFeatureEnabled, isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'

// ── Shared InfoCard ───────────────────────────────────────────
const InfoCard = ({ label, children }) => (
    <div className="flex flex-col gap-1.5 p-3.5 rounded-xl" style={{ background: T.borderSubtle }}>
        <p className="text-[10px] font-black uppercase tracking-widest" style={{ color: T.textMuted }}>{label}</p>
        <div className="text-sm font-semibold" style={{ color: T.textPrimary }}>{children}</div>
    </div>
)

export default function DealPanelOverview({ deal, isAgent, isAssignedToMe, canEdit, leadInfo, onOpenQuoteTab, onDealUpdated }) {
    const { stages, getStageLabel, getStageStyle, isLostStage } = usePipelineStages('DEAL', deal?.pipelineId || null)
    const activeErp = useSelector(state => state.deals?.activeErp || 'NONE')
    const effectiveErp = (deal.activeErp || deal.erpProvider || (activeErp !== 'NONE' ? activeErp : (deal.busySyncStatus && deal.busySyncStatus !== 'NONE' ? 'BUSY_ERP' : (deal.tallySyncStatus && deal.tallySyncStatus !== 'NONE' ? 'TALLY_PRIME' : 'NONE')))).toUpperCase()
    const [stage, setStage] = useState(deal.stage)

    useEffect(() => {
        setStage(deal.stage)
    }, [deal?.id, deal?.stage])
    const [lostDetails, setLostDetails] = useState({
        lostReason: deal.lostReason,
        lostReasonNote: deal.lostReasonNote,
        lostAt: deal.lostAt,
    })
    const [pendingLostStage, setPendingLostStage] = useState(null)
    const [saving, setSaving] = useState(false)
    const [stageError, setStageError] = useState(null)
    const navigate = useNavigate()

    const role = useSelector(state => state.auth.role)
    const entitlements = useSelector(state => state.auth.entitlements)
    const isAdminOrAbove = role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'COMPANY_SUPER_ADMIN'
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const docsUnlocked = role === 'SUPER_ADMIN' || isFeatureEnabled(entitlements, 'documents')

    const canChangeStage = canEdit || (isAgent && isAssignedToMe)
    const assignees = deal.assignees ?? []

    // ── Stage change handler (unchanged) ──────────────────────
    const saveStageChange = async (newStage, lostData = {}) => {
        if (newStage === stage) return
        setStageError(null)
        setSaving(true)
        try {
            const r = await api.put(`/api/deals/${deal.id}`, {
                title: deal.title,
                amount: deal.amount,
                pipelineId: deal.pipelineId ?? null,
                stage: newStage,
                expectedCloseDate: deal.expectedCloseDate,
                accountId: deal.account?.id || null,
                contactId: deal.contact?.id || null,
                lostReason: lostData.lostReason ?? lostDetails.lostReason ?? null,
                lostReasonNote: lostData.lostReasonNote ?? lostDetails.lostReasonNote ?? null,
            })
            setStage(newStage)
            setLostDetails({
                lostReason: r.data.lostReason,
                lostReasonNote: r.data.lostReasonNote,
                lostAt: r.data.lostAt,
            })
            setPendingLostStage(null)
            onDealUpdated?.(r.data)
        } catch (err) {
            setStageError(extractApiErrorMessage(err))
        } finally {
            setSaving(false)
        }
    }

    const handleStageChange = async (newStage) => {
        if (isLostStage(newStage, deal?.pipelineId) && !lostDetails.lostReason) {
            setPendingLostStage(newStage)
            return
        }
        await saveStageChange(newStage)
    }

    const contactName = deal.contact
        ? `${deal.contact.firstName} ${deal.contact.lastName}`
        : 'No value'

    const currentStyle = getStageStyle(stage, deal?.pipelineId)

    return (
        <div className="px-6 py-5 flex flex-col gap-5">

            {/* ── Stage + Value Hero Card ──────────────── */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl"
                style={{
                    background: `linear-gradient(135deg, ${currentStyle.badgeBg} 0%, ${T.surface} 100%)`,
                    border: `1.5px solid ${currentStyle.accent}30`,
                    boxShadow: `0 2px 12px ${currentStyle.accent}12`,
                }}>
                <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center"
                        style={{ background: currentStyle.badgeBg, border: `1.5px solid ${currentStyle.accent}30` }}>
                        <AppIcon name="handshake" className="filled text-[20px]"
                            style={{ color: currentStyle.accent }} />
                    </div>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest"
                            style={{ color: currentStyle.accent }}>Current Stage</p>
                        <p className="text-base font-black mt-0.5" style={{ color: currentStyle.badgeColor }}>
                            {getStageLabel(stage, deal?.pipelineId)}
                        </p>
                    </div>
                </div>
                {deal.amount > 0 && (
                    <div className="text-left sm:text-right">
                        <p className="text-[10px] font-black uppercase tracking-widest" style={{ color: T.textMuted }}>
                            Deal Value
                        </p>
                        <p className="text-xl font-black mt-0.5" style={{ color: T.primary }}>
                            ₹{deal.amount.toLocaleString()}
                        </p>
                    </div>
                )}
            </div>

            {/* ── 3-Stage Order-to-Cash Stepper (Rendered strictly according to plan & active ERP) ── */}
            {effectiveErp !== 'NONE' && !erpUnlocked ? (
                <button
                    type="button"
                    onClick={() => {
                        const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
                        triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                    }}
                    className="w-full p-4 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer hover:opacity-90"
                    style={{ background: T.surfaceRaised, borderColor: T.border }}
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <AppIcon name="lock" className="text-[20px]" style={{ color: T.warning }} />
                        <div className="min-w-0">
                            <p className="text-xs font-extrabold" style={{ color: T.textPrimary }}>Accounting & ERP Fulfillment Sync Locked</p>
                            <p className="text-[11px] truncate" style={{ color: T.textMuted }}>Upgrade your subscription to sync Sales Orders, Challans & Invoices with TallyPrime or BUSY ERP.</p>
                        </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0" style={{ background: T.warningDim, color: T.warning }}>PRO</span>
                </button>
            ) : (
                <>
                    {effectiveErp === 'BUSY_ERP' && (
                        <BusyFulfillmentStepper
                            deal={deal}
                            onStatusUpdated={onDealUpdated}
                            onOpenQuoteTab={onOpenQuoteTab}
                        />
                    )}
                    {effectiveErp === 'TALLY_PRIME' && (
                        <TallyFulfillmentStepper
                            deal={deal}
                            onStatusUpdated={onDealUpdated}
                            onOpenQuoteTab={onOpenQuoteTab}
                        />
                    )}
                </>
            )}

            {/* ── Deal Quote Summary Card ── */}
            <DealQuoteSummaryCard
                deal={deal}
                onOpenQuoteBuilder={onOpenQuoteTab}
            />

            {/* ── Lead Info Card ──────────────────────── */}
            <LeadInfoCard leadInfo={leadInfo} />

            {/* ── Stage changer (unchanged logic) ─────── */}
            {canChangeStage && (
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest mb-2.5" style={{ color: T.textMuted }}>
                        {isAgent ? 'Move Stage' : 'Change Stage'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {stages.map(s => {
                            const ss = getStageStyle(s.stageKey, deal?.pipelineId)
                            const isActive = stage === s.stageKey
                            return (
                                <button key={s.stageKey} disabled={saving}
                                    onClick={() => handleStageChange(s.stageKey)}
                                    className="px-3.5 py-1.5 rounded-full text-[12px] font-bold transition-all"
                                    style={{
                                        background: isActive ? ss.badgeBg : T.surfaceRaised,
                                        color: isActive ? ss.badgeColor : T.textMuted,
                                        border: `1.5px solid ${isActive ? ss.accent : T.border}`,
                                        opacity: saving ? 0.6 : 1,
                                        cursor: saving ? 'not-allowed' : 'pointer',
                                        transform: isActive ? 'scale(1.04)' : 'scale(1)',
                                    }}>
                                    {s.label}
                                </button>
                            )
                        })}
                        {saving && <span className="text-[12px] self-center" style={{ color: T.textMuted }}>Saving…</span>}
                    </div>
                    {stageError && <p className="text-[12px] font-semibold mt-2" style={{ color: T.error }}>{stageError}</p>}
                </div>
            )}

            {/* ── Created by (unchanged logic) ─────────── */}
            {isLostStage(stage, deal?.pipelineId) && lostDetails.lostReason && (
                <div className="p-4 rounded-xl flex flex-col gap-2"
                    style={{ background: T.errorDim, border: `1px solid ${T.error}30` }}>
                    <div className="flex items-center gap-2">
                        <AppIcon name="flag" className="filled text-[16px]" style={{ color: T.error }} />
                        <p className="text-[10px] font-black uppercase tracking-widest" style={{ color: T.error }}>Lost Reason</p>
                    </div>
                    <p className="text-sm font-black" style={{ color: T.textPrimary }}>{lostDetails.lostReason}</p>
                    {lostDetails.lostReasonNote && (
                        <p className="text-[12px] leading-relaxed" style={{ color: T.textSecondary }}>
                            {lostDetails.lostReasonNote}
                        </p>
                    )}
                    {lostDetails.lostAt && (
                        <p className="text-[11px]" style={{ color: T.textMuted }}>
                            Marked lost {new Date(lostDetails.lostAt).toLocaleString('en-IN')}
                        </p>
                    )}
                </div>
            )}

            {isAdminOrAbove && deal.owner && (
                <div className="flex items-center gap-3 p-4 rounded-xl cursor-pointer transition-all duration-150 border border-transparent"
                    onClick={() => navigate(`/team/${deal.owner.id}`)}
                    title={`View ${deal.owner.name}'s Profile`}
                    style={{ background: T.borderSubtle }}
                    onMouseEnter={e => {
                        e.currentTarget.style.background = T.primaryFaint;
                        e.currentTarget.style.borderColor = `${T.primary}20`;
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.background = T.borderSubtle;
                        e.currentTarget.style.borderColor = 'transparent';
                    }}>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0 transition-transform duration-150 hover:scale-105 active:scale-95"
                        style={{ background: T.primaryDim, color: T.primary }}>
                        {deal.owner.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest" style={{ color: T.textMuted }}>Created by</p>
                        <p className="text-sm font-bold hover:text-primary transition-colors hover:underline" style={{ color: T.textPrimary }}>
                            {deal.owner.name}
                            <span className="ml-2 text-[11px] font-normal" style={{ color: T.textMuted }}>({deal.owner.role})</span>
                        </p>
                    </div>
                </div>
            )}

            {/* ── Assignees (unchanged logic) ──────────── */}
            <div className="p-4 rounded-xl" style={{ background: T.borderSubtle, border: `1px solid ${T.border}` }}>
                <p className="text-[10px] font-black uppercase tracking-widest mb-3" style={{ color: T.textMuted }}>
                    {assignees.length > 0 ? `Assigned to (${assignees.length})` : 'Assigned to'}
                </p>
                {assignees.length === 0 ? (
                    <p className="text-sm" style={{ color: T.textMuted }}>Unassigned</p>
                ) : (
                    <div className="flex flex-col gap-2">
                        {assignees.map(u => (
                            <div key={u.id} className="flex items-center gap-2.5 cursor-pointer hover:opacity-85"
                                onClick={() => navigate(`/team/${u.id}`)}
                                title={`View ${u.name}'s Profile`}>
                                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-transform duration-150 hover:scale-105 active:scale-95"
                                    style={{ background: T.primaryDim, color: T.primary }}>
                                    {u.name.charAt(0).toUpperCase()}
                                </div>
                                <div>
                                    <p className="text-sm font-semibold hover:text-primary transition-colors hover:underline" style={{ color: T.textPrimary }}>{u.name}</p>
                                    <p className="text-[11px]" style={{ color: T.textMuted }}>{u.role}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* ── Deal details grid ─────────────────────── */}
            <div>
                <p className="text-[10px] font-black uppercase tracking-widest mb-3" style={{ color: T.textMuted }}>
                    Deal Details
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <InfoCard label="Amount">
                        <span style={{ color: deal.amount > 0 ? T.primary : T.textMuted }}>
                            {deal.amount > 0 ? `₹${deal.amount.toLocaleString()}` : '0'}
                        </span>
                    </InfoCard>
                    <InfoCard label="Expected Close">
                        <span style={{ color: deal.expectedCloseDate ? T.textPrimary : T.textMuted }}>
                            {deal.expectedCloseDate || 'No value'}
                        </span>
                    </InfoCard>
                    <InfoCard label="Account">
                        {deal.account ? (
                            <button onClick={() => navigate(`/accounts/${deal.account.id}`)}
                                className="hover:underline text-left font-bold"
                                style={{ color: T.primary }}>
                                {deal.account.name}
                            </button>
                        ) : <span style={{ color: T.textMuted }}>0</span>}
                    </InfoCard>
                    <InfoCard label="Contact">
                        {deal.contact ? (
                            <button onClick={() => navigate(`/contacts/${deal.contact.id}`)}
                                className="hover:underline text-left font-bold"
                                style={{ color: T.primary }}>
                                {contactName}
                            </button>
                        ) : <span style={{ color: T.textMuted }}>0</span>}
                    </InfoCard>
                    <InfoCard label="Created">
                        <span style={{ color: deal.createdAt ? T.textPrimary : T.textMuted }}>
                            {deal.createdAt ? new Date(deal.createdAt).toLocaleDateString() : 'No value'}
                        </span>
                    </InfoCard>
                </div>
            </div>

            {/* ── Custom Fields ─────────────────────── */}
            <CustomFieldsDisplay 
                entityType="DEAL" 
                values={deal.customValues || {}} 
                FieldComponent={({ label, value }) => (
                    <InfoCard label={label}>
                        <span style={{ color: value !== 'No value' ? T.textPrimary : T.textMuted }}>
                            {value}
                        </span>
                    </InfoCard>
                )} 
            />

            {/* ── Documents Section ────────────────────── */}
            {!isAgent && (
                docsUnlocked ? (
                    <div className="p-4 rounded-xl" style={{ background: T.borderSubtle, border: `1px solid ${T.border}` }}>
                        <DocumentList entityType="deal" entityId={Number(deal.id)} />
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => {
                            const meta = resolveFeatureMeta(entitlements, 'documents', 'Document Vault')
                            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                        }}
                        className="w-full p-4 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer hover:opacity-90"
                        style={{ background: T.borderSubtle, borderColor: T.border }}
                    >
                        <div className="flex items-center gap-3">
                            <AppIcon name="folder_off" className="text-[20px]" style={{ color: T.warning }} />
                            <div>
                                <p className="text-xs font-extrabold" style={{ color: T.textPrimary }}>Document Vault Locked</p>
                                <p className="text-[11px]" style={{ color: T.textMuted }}>Upgrade your plan to upload & manage deal documents.</p>
                            </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0" style={{ background: T.warningDim, color: T.warning }}>PRO</span>
                    </button>
                )
            )}

            <LostDealReasonModal
                open={Boolean(pendingLostStage)}
                deal={{ ...deal, ...lostDetails }}
                saving={saving}
                onClose={() => setPendingLostStage(null)}
                onConfirm={(payload) => saveStageChange(pendingLostStage, payload)}
            />
        </div>
    )
}
