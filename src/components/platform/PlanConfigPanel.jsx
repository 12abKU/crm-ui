import { useEffect, useState } from 'react'
import { T } from '../../constants/theme'
import {
  getPlatformBillingPlans,
  getPlatformCompanyLicense,
  updatePlatformCompanyLicense,
} from '../../api/billing'
import api from '../../api'
import ConfirmModal from '../ui/ConfirmModal'

const LIMIT_FIELDS = [
  { key: 'maxUsers', label: 'Max Users', icon: 'group', desc: 'Maximum users across all roles', color: T.primary, bg: T.primaryDim },
  { key: 'maxContacts', label: 'Max Contacts', icon: 'contacts', desc: 'Maximum CRM contacts', color: T.success, bg: T.successDim },
  { key: 'maxAccounts', label: 'Max Accounts', icon: 'business', desc: 'Maximum company accounts', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  { key: 'maxDeals', label: 'Max Deals', icon: 'handshake', desc: 'Maximum active deals', color: '#8B5CF6', bg: 'rgba(139,92,246,0.12)' },
  { key: 'maxStorageBytes', label: 'Max Storage (MB)', icon: 'hard_drive', desc: 'Document vault & file storage in MB', color: '#E11D48', bg: 'rgba(225,29,72,0.12)' },
]

const SUB_STATUSES = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'HALTED', 'PAUSED', 'CANCELLED']

function toDateInput(dt) {
  if (!dt) return ''
  return String(dt).slice(0, 10)
}

function Spinner() {
  return (
    <div style={{
      width: 16, height: 16, borderRadius: '50%',
      border: `2px solid ${T.primary}`, borderTopColor: 'transparent',
      animation: 'spin 0.7s linear infinite', display: 'inline-block',
    }} />
  )
}

export default function PlanConfigPanel({ companyId, onSaved }) {
  const [license, setLicense] = useState(null)
  const [plans, setPlans] = useState([])
  const [form, setForm] = useState({})
  const [overrides, setOverrides] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [showConfirmReset, setShowConfirmReset] = useState(false)
  const [status, setStatus] = useState(null)
  const [dirty, setDirty] = useState(false)

  const syncState = (data) => {
    setLicense(data)
    setForm({
      planCode: data.planCode || 'FREE',
      subscriptionStatus: data.subscriptionStatus || 'TRIAL',
      seatQuantity: data.seatQuantity || 1,
      currentStart: toDateInput(data.currentStart),
      currentEnd: toDateInput(data.currentEnd),
      graceUntil: toDateInput(data.graceUntil),
      trialEndsAt: toDateInput(data.trialEndsAt),
      manualOverride: Boolean(data.manualOverride),
      notes: data.notes || '',
      maxUsers: data.maxUsers ?? 5,
      maxContacts: data.maxContacts ?? 50,
      maxAccounts: data.maxAccounts ?? 10,
      maxDeals: data.maxDeals ?? 20,
      maxStorageBytes: Math.max(1, Math.floor((data.maxStorageBytes || 5368709120) / (1024 * 1024))),
    })
    setOverrides({ ...(data.featureOverrides || {}) })
    setDirty(false)
  }

  const load = async () => {
    setLoading(true)
    try {
      const [licData, planList] = await Promise.all([
        getPlatformCompanyLicense(companyId),
        getPlatformBillingPlans().catch(() => []),
      ])
      setPlans(Array.isArray(planList) ? planList : [])
      syncState(licData)
    } catch (e) {
      setStatus({ type: 'error', msg: e?.response?.data?.message || 'Failed to load company license & quotas' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [companyId])

  const handleField = (key, val) => {
    setForm((f) => ({ ...f, [key]: val }))
    setDirty(true)
    setStatus(null)
  }

  const setFeatureOverride = (featureKey, mode) => {
    setOverrides((prev) => {
      const next = { ...prev }
      if (mode === 'INHERIT') {
        delete next[featureKey]
      } else {
        next[featureKey] = mode === 'ALLOW'
      }
      return next
    })
    setDirty(true)
    setStatus(null)
  }

  const buildOverridePayload = () => {
    const out = {}
    const catalog = license?.featureCatalog || []
    for (const f of catalog) {
      out[f.key] = Object.prototype.hasOwnProperty.call(overrides, f.key) ? overrides[f.key] : null
    }
    return out
  }

  const handleSave = async (e) => {
    e.preventDefault()
    for (const { key, label } of LIMIT_FIELDS) {
      const v = parseInt(form[key], 10)
      if (isNaN(v) || v < 1) {
        setStatus({ type: 'error', msg: `${label} must be a positive number.` })
        return
      }
    }
    setSaving(true)
    setStatus(null)
    try {
      const saved = await updatePlatformCompanyLicense(companyId, {
        planCode: form.planCode,
        subscriptionStatus: form.subscriptionStatus,
        seatQuantity: Number(form.seatQuantity) || 1,
        currentStart: form.currentStart || null,
        currentEnd: form.currentEnd || null,
        graceUntil: form.graceUntil || null,
        trialEndsAt: form.trialEndsAt || null,
        manualOverride: Boolean(form.manualOverride),
        notes: form.notes,
        maxUsers: Number(form.maxUsers),
        maxContacts: Number(form.maxContacts),
        maxAccounts: Number(form.maxAccounts),
        maxDeals: Number(form.maxDeals),
        maxStorageBytes: Number(form.maxStorageBytes) * 1024 * 1024,
        featureOverrides: buildOverridePayload(),
      })
      syncState(saved)
      setStatus({ type: 'success', msg: 'Company license, payment cycle, quotas & feature overrides saved!' })
      onSaved?.(saved)
    } catch (err) {
      setStatus({ type: 'error', msg: err?.response?.data?.message || 'Failed to save license changes.' })
    } finally {
      setSaving(false)
    }
  }

  const runQuickAction = async (payload, successMsg) => {
    setSaving(true)
    setStatus(null)
    try {
      const saved = await updatePlatformCompanyLicense(companyId, payload)
      syncState(saved)
      setStatus({ type: 'success', msg: successMsg })
      onSaved?.(saved)
    } catch (err) {
      setStatus({ type: 'error', msg: err?.response?.data?.message || 'Action failed' })
    } finally {
      setSaving(false)
    }
  }

  const executeReset = async () => {
    setShowConfirmReset(false)
    setResetting(true)
    setStatus(null)
    try {
      await api.delete(`/api/platform/companies/${companyId}/plan-config`)
      await load()
      setStatus({ type: 'success', msg: 'Custom overrides cleared and reverted to active plan defaults.' })
      onSaved?.(null)
    } catch {
      setStatus({ type: 'error', msg: 'Failed to reset overrides.' })
    } finally {
      setResetting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner />
      </div>
    )
  }

  const catalog = license?.featureCatalog || []
  const planFlags = license?.planFeatureFlags || {}

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-base font-black" style={{ color: T.textPrimary }}>
            License, Payment Cycle, Quotas &amp; Feature Overrides
          </p>
          <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
            Control subscription plan, billing cycle dates, grace periods, seat limits, and per-feature ON/OFF overrides for this company.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => runQuickAction({ renewMonths: 1 }, 'Renewed subscription cycle by +1 month.')}
            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            style={{ background: T.successDim, color: T.success }}
          >
            +1 Month Renewal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => runQuickAction({ renewMonths: 12 }, 'Renewed subscription cycle by +1 year.')}
            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            style={{ background: T.primaryDim, color: T.primary }}
          >
            +1 Year Renewal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => runQuickAction({ grantGraceDays: 5 }, 'Granted +5 days grace period (PAST_DUE).')}
            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            style={{ background: 'rgba(245,158,11,0.14)', color: '#D97706' }}
          >
            +5d Grace
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => runQuickAction({ syncQuotasFromPlan: true }, 'Synced company quotas from assigned plan.')}
            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            style={{ background: T.surfaceRaised, color: T.textSecondary, border: `1px solid ${T.border}` }}
          >
            Sync Plan Quotas
          </button>
        </div>
      </div>

      {status && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold"
          style={{
            background: status.type === 'success' ? T.successDim : T.errorDim,
            border: `1px solid ${status.type === 'success' ? T.success + '40' : T.error + '40'}`,
            color: status.type === 'success' ? T.success : T.error,
          }}>
          <span className="material-symbols-outlined text-[16px]">
            {status.type === 'success' ? 'check_circle' : 'error'}
          </span>
          {status.msg}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Subscription Plan & Time Limits */}
        <div className="p-4 sm:p-5 rounded-2xl border space-y-4" style={{ background: T.bg, borderColor: T.border }}>
          <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
            Subscription Plan, Lifecycle &amp; Time Limits
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Assigned Plan &amp; Cycle</label>
              <select value={form.planCode || 'FREE'} onChange={(e) => handleField('planCode', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border font-bold text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                {plans.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name} ({p.billingInterval} · ₹{p.amountInr ?? 0})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Subscription Status</label>
              <select value={form.subscriptionStatus || 'TRIAL'} onChange={(e) => handleField('subscriptionStatus', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border font-bold text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
                {SUB_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Seat Quantity</label>
              <input type="number" min="1" value={form.seatQuantity ?? 1} onChange={(e) => handleField('seatQuantity', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer" style={{ color: T.textPrimary }}>
                <input type="checkbox" checked={Boolean(form.manualOverride)} onChange={(e) => handleField('manualOverride', e.target.checked)} />
                Lock Custom Quotas (Manual Override)
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Cycle Start Date</label>
              <input type="date" value={form.currentStart || ''} onChange={(e) => handleField('currentStart', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Renewal / Expiry Date</label>
              <input type="date" value={form.currentEnd || ''} onChange={(e) => handleField('currentEnd', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Grace Until</label>
              <input type="date" value={form.graceUntil || ''} onChange={(e) => handleField('graceUntil', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
            <div>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Trial Ends At</label>
              <input type="date" value={form.trialEndsAt || ''} onChange={(e) => handleField('trialEndsAt', e.target.value)} className="w-full px-2.5 py-2 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
          </div>
        </div>

        {/* User & Quota Limit Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {LIMIT_FIELDS.map(({ key, label, icon, desc, color, bg }) => (
            <div key={key} className="rounded-2xl p-4 flex flex-col gap-3"
              style={{
                background: T.bg,
                border: `1px solid ${T.border}`,
              }}>
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: bg }}>
                  <span className="material-symbols-outlined text-[17px]" style={{ color }}>{icon}</span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate" style={{ color: T.textPrimary }}>{label}</p>
                  <p className="text-[10px] leading-snug" style={{ color: T.textMuted }}>{desc}</p>
                </div>
              </div>
              <input
                type="number"
                min="1"
                max="9999999"
                className="crm-input text-center text-base font-black"
                style={{ color, borderColor: color + '40' }}
                value={form[key] ?? ''}
                onChange={(e) => handleField(key, e.target.value)}
              />
            </div>
          ))}
        </div>

        {/* Per-Company Feature Overrides */}
        <div className="p-4 sm:p-5 rounded-2xl border space-y-3" style={{ background: T.bg, borderColor: T.border }}>
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
              Per-Company Feature Overrides
            </h4>
            <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
              Leave on <strong>Inherit</strong> to follow the company&apos;s plan, or force individual features <strong>Allow</strong> / <strong>Block</strong> for this tenant only.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {catalog.map((f) => {
              const hasOverride = Object.prototype.hasOwnProperty.call(overrides, f.key)
              const mode = !hasOverride ? 'INHERIT' : overrides[f.key] ? 'ALLOW' : 'BLOCK'
              const planDefault = Boolean(planFlags[f.key])
              return (
                <div key={f.key} className="p-2.5 rounded-xl border flex items-center justify-between gap-2" style={{ background: T.surface, borderColor: hasOverride ? T.primary + '55' : T.border }}>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate" style={{ color: T.textPrimary }}>{f.label}</p>
                    <p className="text-[10px]" style={{ color: T.textMuted }}>
                      Plan: {planDefault ? 'ON' : 'OFF'}
                    </p>
                  </div>
                  <div className="flex rounded-lg overflow-hidden border shrink-0 text-[10px] font-bold" style={{ borderColor: T.border }}>
                    {['INHERIT', 'ALLOW', 'BLOCK'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFeatureOverride(f.key, m)}
                        className="px-2 py-1 cursor-pointer"
                        style={{
                          background: mode === m
                            ? (m === 'ALLOW' ? '#10B981' : m === 'BLOCK' ? '#EF4444' : T.primary)
                            : 'transparent',
                          color: mode === m ? '#fff' : T.textMuted,
                        }}
                      >
                        {m === 'INHERIT' ? 'Plan' : m === 'ALLOW' ? 'On' : 'Off'}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-4" style={{ borderTop: `1px solid ${T.border}` }}>
          <button
            type="button"
            onClick={() => setShowConfirmReset(true)}
            disabled={resetting || saving}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
            style={{ background: T.errorDim, color: T.error, border: `1px solid ${T.error}30` }}
          >
            {resetting ? <Spinner /> : <span className="material-symbols-outlined text-[15px]">restart_alt</span>}
            Clear Overrides
          </button>

          <button
            type="submit"
            disabled={saving || !dirty}
            className="crm-btn-primary flex items-center gap-2 text-sm px-6"
            style={{ opacity: saving || !dirty ? 0.6 : 1 }}
          >
            {saving ? <Spinner /> : <span className="material-symbols-outlined text-[15px]">save</span>}
            {saving ? 'Saving…' : 'Save License & Quotas'}
          </button>
        </div>
      </form>

      {showConfirmReset && (
        <ConfirmModal
          isOpen={showConfirmReset}
          title="Clear Custom Overrides"
          message="Revert this company's custom feature overrides and quotas back to its assigned subscription plan?"
          confirmText="Clear Overrides"
          onConfirm={executeReset}
          onCancel={() => setShowConfirmReset(false)}
        />
      )}
    </div>
  )
}
