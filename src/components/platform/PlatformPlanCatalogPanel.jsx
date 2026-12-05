import { useCallback, useEffect, useState } from 'react'
import { T } from '../../constants/theme'
import { INDIAN_STATES, INDIAN_STATE_OPTIONS } from '../../constants/indianStates'
import SearchableSelect from '../SearchableSelect'
import OnPremLicenseIssuerPanel from './OnPremLicenseIssuerPanel'
import {
  getPlatformBillingPlans,
  createPlatformBillingPlan,
  updatePlatformBillingPlan,
  deletePlatformBillingPlan,
  getPlatformGstConfig,
  updatePlatformGstConfig,
  getPlatformLicensingConfig,
  updatePlatformLicensingPolicy,
  addPlatformFeature,
  deletePlatformFeature,
} from '../../api/billing'

const SUB_TABS = [
  { id: 'plans', label: 'Plans, Quotas & Features' },
  { id: 'features', label: 'Feature Catalog (Add/Remove)' },
  { id: 'policy', label: 'Time Limits & Grace Policy' },
  { id: 'onprem', label: 'On-Premise .lic Issuer' },
  { id: 'gst', label: 'Seller GST Profile' },
]

export default function PlatformPlanCatalogPanel() {
  const [expanded, setExpanded] = useState(false)
  const [subTab, setSubTab] = useState('plans')
  const [plans, setPlans] = useState([])
  const [drafts, setDrafts] = useState({})
  const [featureCatalog, setFeatureCatalog] = useState([])
  const [policyDraft, setPolicyDraft] = useState({
    defaultTrialDays: 14,
    defaultGraceDays: 5,
    renewalReminderDays: 7,
    postGraceAction: 'HALT_READ_ONLY',
  })
  const [gstDraft, setGstDraft] = useState({
    legalName: '',
    gstin: '',
    stateCode: '27',
    address: '',
  })
  const [showCreatePlan, setShowCreatePlan] = useState(false)
  const [newPlan, setNewPlan] = useState({
    code: '',
    name: '',
    tier: 'PRO',
    billingInterval: 'MONTHLY',
    amountInr: 1499,
    gstRatePercent: 18,
    sacCode: '998315',
    maxUsers: 15,
    maxContacts: 500,
    maxAccounts: 100,
    maxDeals: 250,
    maxStorageGb: 15,
    tagline: '',
  })
  const [newFeature, setNewFeature] = useState({
    key: '',
    label: '',
    category: 'Custom',
    description: '',
    defaultFree: false,
    defaultPro: true,
    defaultEnterprise: true,
  })
  const [loading, setLoading] = useState(false)
  const [savingCode, setSavingCode] = useState('')
  const [savingGst, setSavingGst] = useState(false)
  const [savingPolicy, setSavingPolicy] = useState(false)
  const [creatingPlan, setCreatingPlan] = useState(false)
  const [creatingFeature, setCreatingFeature] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const syncDrafts = (list) => {
    const next = {}
    for (const p of list) {
      next[p.code] = {
        name: p.name || p.code,
        tier: p.tier || 'PRO',
        billingInterval: p.billingInterval || 'MONTHLY',
        amountInr: p.amountInr ?? 0,
        gstRatePercent: p.gstRatePercent ?? 18,
        gstInclusive: Boolean(p.gstInclusive),
        sacCode: p.sacCode || '998315',
        maxUsers: p.maxUsers ?? 5,
        maxContacts: p.maxContacts ?? 50,
        maxAccounts: p.maxAccounts ?? 10,
        maxDeals: p.maxDeals ?? 20,
        maxStorageGb: p.maxStorageGb ?? 5,
        annualSavingsPercent: p.annualSavingsPercent ?? 0,
        badge: p.badge || '',
        tagline: p.tagline || '',
        active: Boolean(p.active),
        featureFlags: { ...(p.featureFlags || {}) },
      }
    }
    setDrafts(next)
  }

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [list, gstCfg, licCfg] = await Promise.all([
        getPlatformBillingPlans(),
        getPlatformGstConfig().catch(() => null),
        getPlatformLicensingConfig().catch(() => null),
      ])
      const arr = Array.isArray(list) ? list : []
      setPlans(arr)
      syncDrafts(arr)
      if (gstCfg) {
        setGstDraft({
          legalName: gstCfg.legalName || '',
          gstin: gstCfg.gstin || '',
          stateCode: gstCfg.stateCode || '27',
          address: gstCfg.address || '',
        })
      }
      if (licCfg) {
        setFeatureCatalog(Array.isArray(licCfg.featureCatalog) ? licCfg.featureCatalog : [])
        if (licCfg.policy) {
          setPolicyDraft({
            defaultTrialDays: licCfg.policy.defaultTrialDays ?? 14,
            defaultGraceDays: licCfg.policy.defaultGraceDays ?? 5,
            renewalReminderDays: licCfg.policy.renewalReminderDays ?? 7,
            postGraceAction: licCfg.policy.postGraceAction || 'HALT_READ_ONLY',
          })
        }
      }
    } catch (e) {
      setFeedback({ type: 'error', text: e?.response?.data?.message || 'Unable to load platform licensing configuration.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (expanded && plans.length === 0) {
      loadAll()
    }
  }, [expanded, plans.length, loadAll])

  const updateField = (code, key, val) => {
    setDrafts((prev) => ({
      ...prev,
      [code]: {
        ...prev[code],
        [key]: val,
      },
    }))
  }

  const togglePlanFeature = (code, featureKey) => {
    setDrafts((prev) => {
      const curr = prev[code] || {}
      const flags = { ...(curr.featureFlags || {}) }
      flags[featureKey] = !Boolean(flags[featureKey])
      return {
        ...prev,
        [code]: { ...curr, featureFlags: flags },
      }
    })
  }

  const setAllPlanFeatures = (code, value) => {
    setDrafts((prev) => {
      const curr = prev[code] || {}
      const flags = { ...(curr.featureFlags || {}) }
      for (const f of featureCatalog) {
        flags[f.key] = value
      }
      return { ...prev, [code]: { ...curr, featureFlags: flags } }
    })
  }

  const handleSaveGst = async (e) => {
    e.preventDefault()
    setSavingGst(true)
    setFeedback(null)
    try {
      const updated = await updatePlatformGstConfig(gstDraft)
      setGstDraft({
        legalName: updated.legalName || '',
        gstin: updated.gstin || '',
        stateCode: updated.stateCode || '27',
        address: updated.address || '',
      })
      setFeedback({
        type: 'success',
        text: `Saved Seller GST profile (${updated.legalName} · State ${updated.stateCode} · GSTIN ${updated.gstin || 'N/A'}).`,
      })
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || 'Failed to update Seller GST configuration',
      })
    } finally {
      setSavingGst(false)
    }
  }

  const handleSavePlan = async (code) => {
    const d = drafts[code]
    if (!d) return
    setSavingCode(code)
    setFeedback(null)
    try {
      const updated = await updatePlatformBillingPlan(code, {
        name: d.name,
        tier: d.tier,
        billingInterval: d.billingInterval,
        amountInr: Number(d.amountInr),
        gstRatePercent: Number(d.gstRatePercent),
        gstInclusive: Boolean(d.gstInclusive),
        sacCode: d.sacCode,
        maxUsers: Number(d.maxUsers),
        maxContacts: Number(d.maxContacts),
        maxAccounts: Number(d.maxAccounts),
        maxDeals: Number(d.maxDeals),
        maxStorageGb: Number(d.maxStorageGb),
        annualSavingsPercent: Number(d.annualSavingsPercent),
        badge: d.badge,
        tagline: d.tagline,
        active: Boolean(d.active),
        featureFlags: d.featureFlags,
      })
      setPlans((prev) => prev.map((p) => (p.code === code ? updated : p)))
      setDrafts((prev) => ({
        ...prev,
        [code]: {
          ...prev[code],
          amountInr: updated.amountInr ?? prev[code].amountInr,
          gstRatePercent: updated.gstRatePercent ?? prev[code].gstRatePercent,
          maxUsers: updated.maxUsers ?? prev[code].maxUsers,
          maxContacts: updated.maxContacts ?? prev[code].maxContacts,
          maxAccounts: updated.maxAccounts ?? prev[code].maxAccounts,
          maxDeals: updated.maxDeals ?? prev[code].maxDeals,
          maxStorageGb: updated.maxStorageGb ?? prev[code].maxStorageGb,
          featureFlags: { ...(updated.featureFlags || prev[code].featureFlags) },
        },
      }))
      setFeedback({
        type: 'success',
        text: updated.razorpayPlanReset
          ? `Saved ${updated.name} (₹${Number(updated.totalAmountInr).toLocaleString('en-IN')} incl. GST) & feature flags. Razorpay Plan ID reset for new checkouts.`
          : `Saved ${updated.name} — feature flags, quotas, and pricing are live immediately.`,
      })
    } catch (e) {
      setFeedback({
        type: 'error',
        text: e?.response?.data?.message || `Failed to update ${code}`,
      })
    } finally {
      setSavingCode('')
    }
  }

  const handleCreatePlan = async (e) => {
    e.preventDefault()
    setCreatingPlan(true)
    setFeedback(null)
    try {
      const created = await createPlatformBillingPlan({
        ...newPlan,
        amountInr: newPlan.tier === 'FREE' ? 0 : Number(newPlan.amountInr),
        gstRatePercent: Number(newPlan.gstRatePercent),
        maxUsers: Number(newPlan.maxUsers),
        maxContacts: Number(newPlan.maxContacts),
        maxAccounts: Number(newPlan.maxAccounts),
        maxDeals: Number(newPlan.maxDeals),
        maxStorageGb: Number(newPlan.maxStorageGb),
      })
      setPlans((prev) => [...prev, created])
      syncDrafts([...plans, created])
      setShowCreatePlan(false)
      setNewPlan({
        code: '',
        name: '',
        tier: 'PRO',
        billingInterval: 'MONTHLY',
        amountInr: 1499,
        gstRatePercent: 18,
        sacCode: '998315',
        maxUsers: 15,
        maxContacts: 500,
        maxAccounts: 100,
        maxDeals: 250,
        maxStorageGb: 15,
        tagline: '',
      })
      setFeedback({ type: 'success', text: `Created custom plan ${created.code} (${created.name}).` })
    } catch (e) {
      setFeedback({ type: 'error', text: e?.response?.data?.message || 'Failed to create plan' })
    } finally {
      setCreatingPlan(false)
    }
  }

  const handleDeletePlan = async (code) => {
    setSavingCode(code)
    setFeedback(null)
    try {
      await deletePlatformBillingPlan(code)
      const next = plans.filter((p) => p.code !== code)
      setPlans(next)
      syncDrafts(next)
      setFeedback({ type: 'success', text: `Deleted custom plan ${code}.` })
    } catch (e) {
      setFeedback({ type: 'error', text: e?.response?.data?.message || `Could not delete ${code}` })
    } finally {
      setSavingCode('')
    }
  }

  const handleAddFeature = async (e) => {
    e.preventDefault()
    setCreatingFeature(true)
    setFeedback(null)
    try {
      const catalog = await addPlatformFeature(newFeature)
      setFeatureCatalog(Array.isArray(catalog) ? catalog : [])
      setNewFeature({
        key: '',
        label: '',
        category: 'Custom',
        description: '',
        defaultFree: false,
        defaultPro: true,
        defaultEnterprise: true,
      })
      await loadAll()
      setFeedback({ type: 'success', text: `Added feature flag '${newFeature.key}' across plan catalog.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Failed to add custom feature flag' })
    } finally {
      setCreatingFeature(false)
    }
  }

  const handleDeleteFeature = async (key) => {
    setFeedback(null)
    try {
      const catalog = await deletePlatformFeature(key)
      setFeatureCatalog(Array.isArray(catalog) ? catalog : [])
      await loadAll()
      setFeedback({ type: 'success', text: `Removed custom feature flag '${key}'.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Failed to remove feature flag' })
    }
  }

  const handleSavePolicy = async (e) => {
    e.preventDefault()
    setSavingPolicy(true)
    setFeedback(null)
    try {
      const saved = await updatePlatformLicensingPolicy({
        defaultTrialDays: Number(policyDraft.defaultTrialDays),
        defaultGraceDays: Number(policyDraft.defaultGraceDays),
        renewalReminderDays: Number(policyDraft.renewalReminderDays),
        postGraceAction: policyDraft.postGraceAction,
      })
      setPolicyDraft(saved)
      setFeedback({ type: 'success', text: 'Updated global trial, renewal reminder, and grace period policy.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Failed to save licensing policy' })
    } finally {
      setSavingPolicy(false)
    }
  }

  return (
    <div
      className="mb-6 rounded-2xl border overflow-hidden"
      style={{ background: T.surface, borderColor: T.border }}
    >
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
            SaaS Licensing, Feature Matrix, Quotas &amp; Grace Controls
          </h3>
          <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
            Configure subscription tiers, payment cycles, user/quota limits, all CRM feature flags (turn ON/OFF or add/remove), trial/grace policies &amp; Seller GST.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer shrink-0"
          style={{ background: expanded ? T.surfaceHigh : T.primary, color: expanded ? T.textPrimary : '#FFFFFF', border: `1px solid ${T.border}` }}
        >
          {expanded ? 'Hide Licensing Console' : 'Configure Plans, Features & Policies'}
        </button>
      </div>

      {expanded && (
        <div className="p-4 sm:p-5 pt-3 border-t space-y-5" style={{ borderColor: T.border }}>
          <div className="flex flex-wrap gap-1.5 p-1 rounded-xl w-full overflow-x-auto" style={{ background: T.bg, border: `1px solid ${T.border}` }}>
            {SUB_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-all"
                style={{
                  background: subTab === t.id ? T.primary : 'transparent',
                  color: subTab === t.id ? '#fff' : T.textMuted,
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {feedback && (
            <div
              className="p-3 rounded-xl border text-xs font-bold"
              style={{
                background: feedback.type === 'error' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
                borderColor: feedback.type === 'error' ? '#EF4444' : '#10B981',
                color: feedback.type === 'error' ? '#EF4444' : '#10B981',
              }}
            >
              {feedback.text}
            </div>
          )}

          {loading ? (
            <p className="text-xs py-6 text-center" style={{ color: T.textMuted }}>Loading licensing configuration...</p>
          ) : (
            <>
              {subTab === 'plans' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs" style={{ color: T.textMuted }}>
                      Toggle any CRM feature ON/OFF per plan or create custom plans with Monthly, Quarterly, Annual, or Lifetime cycles.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreatePlan((v) => !v)}
                      className="px-3 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer"
                      style={{ background: T.primary }}
                    >
                      {showCreatePlan ? 'Cancel New Plan' : '+ Create Custom Plan'}
                    </button>
                  </div>

                  {showCreatePlan && (
                    <form onSubmit={handleCreatePlan} className="p-4 rounded-xl border space-y-3" style={{ background: T.bg, borderColor: T.primary + '55' }}>
                      <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>New Custom Subscription Plan</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Plan Code (Unique)</label>
                          <input required placeholder="STARTER_QUARTERLY" value={newPlan.code} onChange={(e) => setNewPlan((p) => ({ ...p, code: e.target.value.toUpperCase() }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Display Name</label>
                          <input required placeholder="Starter Quarterly" value={newPlan.name} onChange={(e) => setNewPlan((p) => ({ ...p, name: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Base Tier</label>
                          <select value={newPlan.tier} onChange={(e) => setNewPlan((p) => ({ ...p, tier: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                            <option value="FREE">FREE</option>
                            <option value="PRO">PRO</option>
                            <option value="ENTERPRISE">ENTERPRISE</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Payment Cycle</label>
                          <select value={newPlan.billingInterval} onChange={(e) => setNewPlan((p) => ({ ...p, billingInterval: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                            <option value="MONTHLY">MONTHLY</option>
                            <option value="QUARTERLY">QUARTERLY</option>
                            <option value="ANNUAL">ANNUAL</option>
                            <option value="LIFETIME">LIFETIME</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Price (₹)</label>
                          <input type="number" min="0" disabled={newPlan.tier === 'FREE'} value={newPlan.tier === 'FREE' ? 0 : newPlan.amountInr} onChange={(e) => setNewPlan((p) => ({ ...p, amountInr: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Max Users</label>
                          <input type="number" min="1" value={newPlan.maxUsers} onChange={(e) => setNewPlan((p) => ({ ...p, maxUsers: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Contacts</label>
                          <input type="number" min="1" value={newPlan.maxContacts} onChange={(e) => setNewPlan((p) => ({ ...p, maxContacts: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Accounts</label>
                          <input type="number" min="1" value={newPlan.maxAccounts} onChange={(e) => setNewPlan((p) => ({ ...p, maxAccounts: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Deals</label>
                          <input type="number" min="1" value={newPlan.maxDeals} onChange={(e) => setNewPlan((p) => ({ ...p, maxDeals: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Storage GB</label>
                          <input type="number" min="1" value={newPlan.maxStorageGb} onChange={(e) => setNewPlan((p) => ({ ...p, maxStorageGb: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button type="submit" disabled={creatingPlan} className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer" style={{ background: T.primary }}>
                          {creatingPlan ? 'Creating...' : 'Create Plan'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {plans.map((p) => {
                      const d = drafts[p.code] || {}
                      const isFree = p.tier === 'FREE'
                      const flags = d.featureFlags || {}
                      return (
                        <div
                          key={p.code}
                          className="p-4 rounded-xl border space-y-3"
                          style={{ background: T.bg, borderColor: T.border }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-black" style={{ color: T.textPrimary }}>{p.name}</span>
                                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-500/15 font-bold" style={{ color: T.textMuted }}>
                                  {p.code}
                                </span>
                                <span className="text-[10px] px-2 py-0.5 rounded font-bold" style={{ background: T.primaryDim, color: T.primary }}>
                                  {p.billingInterval}
                                </span>
                              </div>
                              <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
                                Live Total: <strong>₹{Number(p.totalAmountInr || 0).toLocaleString('en-IN')}</strong>
                                {p.razorpayPlanId ? ` · Razorpay Plan: ${p.razorpayPlanId}` : isFree ? ' · Free Tier' : ' · Razorpay auto-provisioned on checkout'}
                              </p>
                            </div>

                            <div className="flex items-center gap-3">
                              {p.customPlan && (
                                <button
                                  type="button"
                                  disabled={savingCode === p.code}
                                  onClick={() => handleDeletePlan(p.code)}
                                  className="text-[11px] font-bold px-2 py-1 rounded cursor-pointer"
                                  style={{ background: 'rgba(239,68,68,0.12)', color: '#EF4444' }}
                                >
                                  Delete
                                </button>
                              )}
                              <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer" style={{ color: T.textPrimary }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(d.active)}
                                  onChange={(e) => updateField(p.code, 'active', e.target.checked)}
                                />
                                Active
                              </label>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                            <div>
                              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Base Price (₹)</label>
                              <input type="number" min="0" step="1" disabled={isFree} value={d.amountInr ?? 0} onChange={(e) => updateField(p.code, 'amountInr', e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>GST %</label>
                              <input type="number" min="0" max="28" value={d.gstRatePercent ?? 18} onChange={(e) => updateField(p.code, 'gstRatePercent', e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>SAC Code</label>
                              <input type="text" value={d.sacCode || ''} onChange={(e) => updateField(p.code, 'sacCode', e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Annual Save %</label>
                              <input type="number" min="0" max="90" value={d.annualSavingsPercent ?? 0} onChange={(e) => updateField(p.code, 'annualSavingsPercent', e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                            {[
                              ['maxUsers', 'Max Users'],
                              ['maxContacts', 'Contacts'],
                              ['maxAccounts', 'Accounts'],
                              ['maxDeals', 'Deals'],
                              ['maxStorageGb', 'Storage GB'],
                            ].map(([k, lbl]) => (
                              <div key={k}>
                                <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>{lbl}</label>
                                <input type="number" min="1" value={d[k] ?? 1} onChange={(e) => updateField(p.code, k, e.target.value)} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                              </div>
                            ))}
                          </div>

                          {/* Feature Flag Switches */}
                          <div className="pt-2 border-t space-y-2" style={{ borderColor: T.border }}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>
                                Feature Flags ({Object.values(flags).filter(Boolean).length}/{featureCatalog.length} Enabled)
                              </span>
                              <div className="flex gap-1.5">
                                <button type="button" onClick={() => setAllPlanFeatures(p.code, true)} className="text-[10px] font-bold px-2 py-0.5 rounded cursor-pointer" style={{ background: 'rgba(16,185,129,0.12)', color: '#10B981' }}>
                                  Enable All
                                </button>
                                <button type="button" onClick={() => setAllPlanFeatures(p.code, false)} className="text-[10px] font-bold px-2 py-0.5 rounded cursor-pointer" style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                  Disable All
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
                              {featureCatalog.map((f) => {
                                const on = Boolean(flags[f.key])
                                return (
                                  <button
                                    key={f.key}
                                    type="button"
                                    title={f.description}
                                    onClick={() => togglePlanFeature(p.code, f.key)}
                                    className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-semibold cursor-pointer transition-all"
                                    style={{
                                      background: on ? 'rgba(16,185,129,0.10)' : T.surface,
                                      borderColor: on ? 'rgba(16,185,129,0.45)' : T.border,
                                      color: on ? '#10B981' : T.textMuted,
                                    }}
                                  >
                                    <span className="truncate">{f.label}</span>
                                    <span className="text-[9px] font-black uppercase shrink-0">{on ? 'ON' : 'OFF'}</span>
                                  </button>
                                )
                              })}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer" style={{ color: T.textMuted }}>
                              <input type="checkbox" checked={Boolean(d.gstInclusive)} onChange={(e) => updateField(p.code, 'gstInclusive', e.target.checked)} />
                              Price is GST-Inclusive
                            </label>

                            <button
                              type="button"
                              disabled={savingCode === p.code}
                              onClick={() => handleSavePlan(p.code)}
                              className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                              style={{ background: T.primary }}
                            >
                              {savingCode === p.code ? 'Saving...' : `Save ${p.code}`}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {subTab === 'features' && (
                <div className="space-y-4">
                  <form onSubmit={handleAddFeature} className="p-4 rounded-xl border space-y-3" style={{ background: T.bg, borderColor: T.border }}>
                    <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
                      Add New Feature Flag
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Feature Key</label>
                        <input required placeholder="e.g. aiCopilot" value={newFeature.key} onChange={(e) => setNewFeature((f) => ({ ...f, key: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Display Name</label>
                        <input required placeholder="e.g. AI Sales Copilot" value={newFeature.label} onChange={(e) => setNewFeature((f) => ({ ...f, label: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Category</label>
                        <input value={newFeature.category} onChange={(e) => setNewFeature((f) => ({ ...f, category: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Description</label>
                        <input placeholder="Short description" value={newFeature.description} onChange={(e) => setNewFeature((f) => ({ ...f, description: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-4 text-xs" style={{ color: T.textPrimary }}>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={newFeature.defaultFree} onChange={(e) => setNewFeature((f) => ({ ...f, defaultFree: e.target.checked }))} />
                          Default ON in FREE
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={newFeature.defaultPro} onChange={(e) => setNewFeature((f) => ({ ...f, defaultPro: e.target.checked }))} />
                          Default ON in PRO
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={newFeature.defaultEnterprise} onChange={(e) => setNewFeature((f) => ({ ...f, defaultEnterprise: e.target.checked }))} />
                          Default ON in ENTERPRISE
                        </label>
                      </div>
                      <button type="submit" disabled={creatingFeature} className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer" style={{ background: T.primary }}>
                        {creatingFeature ? 'Adding...' : '+ Add Feature Flag'}
                      </button>
                    </div>
                  </form>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {featureCatalog.map((f) => (
                      <div key={f.key} className="p-3.5 rounded-xl border flex flex-col justify-between gap-2" style={{ background: T.bg, borderColor: T.border }}>
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-extrabold" style={{ color: T.textPrimary }}>{f.label}</p>
                              <p className="text-[10px] font-mono" style={{ color: T.textMuted }}>{f.key} · {f.category}</p>
                            </div>
                            {f.custom ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteFeature(f.key)}
                                className="text-[10px] font-bold px-2 py-0.5 rounded cursor-pointer"
                                style={{ background: 'rgba(239,68,68,0.12)', color: '#EF4444' }}
                              >
                                Remove
                              </button>
                            ) : (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase" style={{ background: T.surfaceHigh, color: T.textMuted }}>
                                Built-in
                              </span>
                            )}
                          </div>
                          {f.description && (
                            <p className="text-[11px] mt-1.5 leading-snug" style={{ color: T.textSecondary }}>{f.description}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {subTab === 'policy' && (
                <form onSubmit={handleSavePolicy} className="p-4 rounded-xl border space-y-4" style={{ background: T.bg, borderColor: T.border }}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
                        Time Limits, Renewals &amp; Grace Period Policy
                      </h4>
                      <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
                        Controls new workspace trial length, renewal reminder warnings, grace duration after expiry, and what happens once grace ends.
                      </p>
                    </div>
                    <button type="submit" disabled={savingPolicy} className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer shrink-0" style={{ background: T.primary }}>
                      {savingPolicy ? 'Saving...' : 'Save Licensing Policy'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Default Trial Duration (Days)</label>
                      <input type="number" min="1" max="365" value={policyDraft.defaultTrialDays} onChange={(e) => setPolicyDraft((p) => ({ ...p, defaultTrialDays: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Grace Period After Expiry (Days)</label>
                      <input type="number" min="0" max="90" value={policyDraft.defaultGraceDays} onChange={(e) => setPolicyDraft((p) => ({ ...p, defaultGraceDays: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Renewal Reminder Lead (Days)</label>
                      <input type="number" min="1" max="60" value={policyDraft.renewalReminderDays} onChange={(e) => setPolicyDraft((p) => ({ ...p, renewalReminderDays: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Post-Grace Expiration Action</label>
                      <select value={policyDraft.postGraceAction} onChange={(e) => setPolicyDraft((p) => ({ ...p, postGraceAction: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                        <option value="HALT_READ_ONLY">Read-Only Lock (402 until paid)</option>
                        <option value="DOWNGRADE_TO_FREE">Auto-Downgrade to Free Tier</option>
                        <option value="SUSPEND">Suspend Tenant Access</option>
                      </select>
                    </div>
                  </div>
                </form>
              )}

              {subTab === 'onprem' && (
                <OnPremLicenseIssuerPanel plans={plans} featureCatalog={featureCatalog} />
              )}

              {subTab === 'gst' && (
                <form
                  onSubmit={handleSaveGst}
                  className="p-4 rounded-xl border space-y-3"
                  style={{ background: T.bg, borderColor: T.border }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
                        Seller GST Configuration (Company Tax Invoice &amp; State)
                      </h4>
                      <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
                        Buyers inside this state code are billed CGST+SGST; buyers outside this state are billed IGST.
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={savingGst}
                      className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer disabled:opacity-50 shrink-0"
                      style={{ background: T.primary }}
                    >
                      {savingGst ? 'Saving GST...' : 'Save Seller GST'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Seller Legal Name</label>
                      <input type="text" required value={gstDraft.legalName} onChange={(e) => setGstDraft((prev) => ({ ...prev, legalName: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Seller 15-Digit GSTIN</label>
                      <input
                        type="text"
                        maxLength={15}
                        value={gstDraft.gstin}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                          setGstDraft((prev) => ({
                            ...prev,
                            gstin: val,
                            stateCode: /^[0-9]{2}/.test(val) ? val.slice(0, 2) : prev.stateCode,
                          }))
                        }}
                        placeholder="07AABCI0000A1Z5"
                        className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Seller State Code</label>
                      <SearchableSelect
                        value={gstDraft.stateCode}
                        onChange={(val) => setGstDraft((prev) => ({ ...prev, stateCode: val || '27' }))}
                        options={
                          !INDIAN_STATES.some(([c]) => c === gstDraft.stateCode) && gstDraft.stateCode
                            ? [{ id: gstDraft.stateCode, label: gstDraft.stateCode }, ...INDIAN_STATE_OPTIONS]
                            : INDIAN_STATE_OPTIONS
                        }
                        maxItems={50}
                        clearable={false}
                        fullWidth
                        placeholder="Search state or code..."
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Registered Office Address</label>
                      <input type="text" required value={gstDraft.address} onChange={(e) => setGstDraft((prev) => ({ ...prev, address: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
