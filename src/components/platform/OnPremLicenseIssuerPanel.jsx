import { useCallback, useEffect, useState } from 'react'
import { T } from '../../constants/theme'
import { useDialog } from '../../contexts/DialogContext'
import {
  getPlatformOnPremStatus,
  listPlatformOnPremLicenses,
  issuePlatformOnPremLicense,
  reissuePlatformOnPremLicense,
  revokePlatformOnPremLicense,
  unrevokePlatformOnPremLicense,
} from '../../api/billing'

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function OnPremLicenseIssuerPanel({ plans = [], featureCatalog = [] }) {
  const { confirm } = useDialog()
  const [status, setStatus] = useState(null)
  const [licenses, setLicenses] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [issuedArtifact, setIssuedArtifact] = useState(null)

  const defaultExpiryDate = new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10)
  const [form, setForm] = useState({
    customerName: '',
    contactEmail: '',
    installationId: '',
    allowedDomains: '',
    deploymentType: 'ON_PREM_LEASE',
    planCode: 'ENT_ANNUAL',
    maxUsers: 25,
    maxContacts: 1000,
    maxAccounts: 200,
    maxDeals: 500,
    maxStorageGb: 50,
    expiresAt: defaultExpiryDate,
    graceDays: 7,
    leaseHours: 168,
    postGraceAction: 'HALT_READ_ONLY',
    featureFlags: {},
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [st, list] = await Promise.all([
        getPlatformOnPremStatus(),
        listPlatformOnPremLicenses(),
      ])
      setStatus(st)
      setLicenses(Array.isArray(list) ? list : [])
    } catch (e) {
      setFeedback({ type: 'error', text: e?.response?.data?.message || 'Failed to load On-Premise Control Plane' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Apply initial template quotas & features when plans arrive
  useEffect(() => {
    const preset = plans.find((p) => p.code === form.planCode)
    if (preset && Object.keys(form.featureFlags).length === 0) {
      setForm((prev) => ({
        ...prev,
        maxUsers: preset.maxUsers ?? prev.maxUsers,
        maxContacts: preset.maxContacts ?? prev.maxContacts,
        maxAccounts: preset.maxAccounts ?? prev.maxAccounts,
        maxDeals: preset.maxDeals ?? prev.maxDeals,
        maxStorageGb: preset.maxStorageGb ?? prev.maxStorageGb,
        featureFlags: { ...(preset.featureFlags || {}) },
      }))
    }
  }, [plans])

  const handlePlanPresetChange = (code) => {
    const preset = plans.find((p) => p.code === code)
    setForm((prev) => ({
      ...prev,
      planCode: code,
      ...(preset ? {
        maxUsers: preset.maxUsers ?? prev.maxUsers,
        maxContacts: preset.maxContacts ?? prev.maxContacts,
        maxAccounts: preset.maxAccounts ?? prev.maxAccounts,
        maxDeals: preset.maxDeals ?? prev.maxDeals,
        maxStorageGb: preset.maxStorageGb ?? prev.maxStorageGb,
        featureFlags: { ...(preset.featureFlags || {}) },
      } : {}),
    }))
  }

  const toggleFeature = (key) => {
    setForm((prev) => ({
      ...prev,
      featureFlags: {
        ...prev.featureFlags,
        [key]: !Boolean(prev.featureFlags[key]),
      },
    }))
  }

  const handleIssue = async (e) => {
    e.preventDefault()
    setSaving(true)
    setFeedback(null)
    try {
      const created = await issuePlatformOnPremLicense({
        customerName: form.customerName.trim(),
        contactEmail: form.contactEmail.trim() || null,
        installationId: form.installationId.trim(),
        allowedDomains: form.allowedDomains.trim() || null,
        deploymentType: form.deploymentType,
        planCode: form.planCode,
        maxUsers: Number(form.maxUsers),
        maxContacts: Number(form.maxContacts),
        maxAccounts: Number(form.maxAccounts),
        maxDeals: Number(form.maxDeals),
        maxStorageGb: Number(form.maxStorageGb),
        expiresAt: form.expiresAt,
        graceDays: Number(form.graceDays),
        leaseHours: Number(form.leaseHours),
        postGraceAction: form.postGraceAction,
        featureFlags: form.featureFlags,
      })
      setIssuedArtifact(created)
      setLicenses((prev) => [created, ...prev])
      setFeedback({ type: 'success', text: `Issued Ed25519-signed license ${created.licenseId} for ${created.customerName}.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Failed to issue On-Premise license' })
    } finally {
      setSaving(false)
    }
  }

  const handleReissue = async (licenseId, extendDays = 365) => {
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await reissuePlatformOnPremLicense(licenseId, { extendDays })
      setIssuedArtifact(updated)
      setLicenses((prev) => prev.map((l) => (l.licenseId === licenseId ? updated : l)))
      setFeedback({ type: 'success', text: `Re-issued & renewed ${licenseId} (+${extendDays} days).` })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Re-issue failed' })
    } finally {
      setSaving(false)
    }
  }

  const handleRevokeToggle = async (lic) => {
    if (!lic.revoked) {
      const ok = await confirm({
        title: 'Revoke Enterprise License?',
        message: `Revoke license ${lic.licenseId} (${lic.customerName || 'customer'})? Connected on-prem instances will lock on their next sync.`,
        confirmText: 'Revoke License',
      })
      if (!ok) return
    }
    setSaving(true)
    setFeedback(null)
    try {
      const updated = lic.revoked
        ? await unrevokePlatformOnPremLicense(lic.licenseId)
        : await revokePlatformOnPremLicense(lic.licenseId, 'Revoked via Platform Admin')
      setLicenses((prev) => prev.map((l) => (l.licenseId === lic.licenseId ? updated : l)))
      setFeedback({ type: 'success', text: updated.revoked ? `Revoked ${lic.licenseId}. Connected instances will lock on next sync.` : `Restored ${lic.licenseId}.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err?.response?.data?.message || 'Status update failed' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-xs py-6 text-center" style={{ color: T.textMuted }}>Loading On-Premise Control Plane...</p>
  }

  return (
    <div className="space-y-5">
      {/* Ed25519 Issuer Key Health Banner */}
      <div className="p-4 rounded-xl border space-y-2" style={{ background: T.bg, borderColor: status?.issuerConfigured ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.4)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
              Ed25519 Cryptographic Signing Status
            </span>
            <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
              {status?.issuerConfigured
                ? `Private key loaded safely from server environment (Key ID: ${status.keyId}). Never distributed to self-hosted clients.`
                : 'Private key (APP_LICENSING_PRIVATE_KEY) is not set in server .env yet — configure it before signing .lic files.'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase" style={{
            background: status?.issuerConfigured ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.14)',
            color: status?.issuerConfigured ? '#10B981' : '#D97706',
          }}>
            {status?.issuerConfigured ? 'Signer Active' : 'Key Required'}
          </span>
        </div>
        {status?.publicKeyBase64 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <span className="font-bold" style={{ color: T.textMuted }}>Public Key (for On-Premise APP_LICENSING_PUBLIC_KEY):</span>
            <code className="px-2 py-0.5 rounded font-mono text-[10px] break-all" style={{ background: T.surface, color: T.textPrimary }}>
              {status.publicKeyBase64}
            </code>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(status.publicKeyBase64)}
              className="px-2 py-0.5 rounded font-bold cursor-pointer"
              style={{ background: T.primaryDim, color: T.primary }}
            >
              Copy
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className="p-3 rounded-xl border text-xs font-bold" style={{
          background: feedback.type === 'error' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
          borderColor: feedback.type === 'error' ? '#EF4444' : '#10B981',
          color: feedback.type === 'error' ? '#EF4444' : '#10B981',
        }}>
          {feedback.text}
        </div>
      )}

      {issuedArtifact?.licFileContent && (
        <div className="p-4 rounded-xl border space-y-2" style={{ background: 'rgba(16,185,129,0.06)', borderColor: '#10B981' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black" style={{ color: '#10B981' }}>
              Signed License Ready: {issuedArtifact.customerName} ({issuedArtifact.licenseId})
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadTextFile(`${issuedArtifact.customerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${issuedArtifact.licenseId}.lic`, issuedArtifact.licFileContent)}
                className="px-3 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer"
                style={{ background: '#10B981' }}
              >
                Download .lic File
              </button>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(issuedArtifact.signedToken)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                style={{ borderColor: T.border, background: T.surface, color: T.textPrimary }}
              >
                Copy Key String
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Issue New Signed License Form */}
      <form onSubmit={handleIssue} className="p-4 rounded-xl border space-y-4" style={{ background: T.bg, borderColor: T.border }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textPrimary }}>
              Issue Strict-Bound On-Premise License (.lic)
            </h4>
            <p className="text-[11px] mt-0.5" style={{ color: T.textMuted }}>
              Ask the client for their server Installation ID from CRM Settings → Billing &amp; License, then sign an offline or hybrid-lease `.lic` file.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving || !status?.issuerConfigured}
            className="px-4 py-1.5 rounded-lg text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
            style={{ background: T.primary }}
          >
            {saving ? 'Signing...' : 'Generate Signed .lic'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Customer Organization *</label>
            <input required placeholder="Acme Industries Pvt Ltd" value={form.customerName} onChange={(e) => setForm((p) => ({ ...p, customerName: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Client Installation ID *</label>
            <input required placeholder="IINV-INST-..." value={form.installationId} onChange={(e) => setForm((p) => ({ ...p, installationId: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Allowed Domains (Optional CSV)</label>
            <input placeholder="crm.acme.in, *.acme.in" value={form.allowedDomains} onChange={(e) => setForm((p) => ({ ...p, allowedDomains: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Verification Mode</label>
            <select value={form.deploymentType} onChange={(e) => setForm((p) => ({ ...p, deploymentType: e.target.value }))} className="w-full px-2.5 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
              <option value="ON_PREM_LEASE">Hybrid Connected Lease (Sync + Revocable)</option>
              <option value="ON_PREM_OFFLINE">Air-Gapped Offline (.lic only)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Plan Template</label>
            <select value={form.planCode} onChange={(e) => handlePlanPresetChange(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
              {plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Max Users</label>
            <input type="number" min="1" value={form.maxUsers} onChange={(e) => setForm((p) => ({ ...p, maxUsers: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Expiry Date</label>
            <input type="date" required value={form.expiresAt} onChange={(e) => setForm((p) => ({ ...p, expiresAt: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Grace Days</label>
            <input type="number" min="0" max="90" value={form.graceDays} onChange={(e) => setForm((p) => ({ ...p, graceDays: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Lease TTL (Hours)</label>
            <input type="number" min="1" max="720" value={form.leaseHours} onChange={(e) => setForm((p) => ({ ...p, leaseHours: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
          </div>
          <div>
            <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>Post-Grace Action</label>
            <select value={form.postGraceAction} onChange={(e) => setForm((p) => ({ ...p, postGraceAction: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}>
              <option value="HALT_READ_ONLY">Read-Only Lock</option>
              <option value="DOWNGRADE_TO_FREE">Downgrade to Free</option>
              <option value="SUSPEND">Suspend Server</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {[
            ['maxContacts', 'Max Contacts'],
            ['maxAccounts', 'Max Accounts'],
            ['maxDeals', 'Max Deals'],
            ['maxStorageGb', 'Max Storage (GB)'],
          ].map(([k, lbl]) => (
            <div key={k}>
              <label className="block text-[10px] font-bold mb-1" style={{ color: T.textMuted }}>{lbl}</label>
              <input type="number" min="1" value={form[k]} onChange={(e) => setForm((p) => ({ ...p, [k]: e.target.value }))} className="w-full px-2 py-1.5 rounded-lg border font-mono text-xs" style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }} />
            </div>
          ))}
        </div>

        {/* Feature Entitlements on .lic */}
        <div className="pt-2 border-t space-y-2" style={{ borderColor: T.border }}>
          <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>
            Licensed Modules Included in .lic ({Object.values(form.featureFlags).filter(Boolean).length}/{featureCatalog.length})
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 max-h-44 overflow-y-auto pr-1">
            {featureCatalog.map((f) => {
              const on = Boolean(form.featureFlags[f.key])
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => toggleFeature(f.key)}
                  className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: on ? 'rgba(16,185,129,0.10)' : T.surface,
                    borderColor: on ? 'rgba(16,185,129,0.45)' : T.border,
                    color: on ? '#10B981' : T.textMuted,
                  }}
                >
                  <span className="truncate">{f.label}</span>
                  <span className="text-[9px] font-black shrink-0">{on ? 'ON' : 'OFF'}</span>
                </button>
              )
            })}
          </div>
        </div>
      </form>

      {/* Issued On-Premise Licenses Ledger */}
      <div className="space-y-2">
        <h4 className="text-xs font-black uppercase tracking-wider" style={{ color: T.textMuted }}>
          Issued On-Premise Licenses ({licenses.length})
        </h4>
        {licenses.length === 0 ? (
          <p className="text-xs p-4 rounded-xl border text-center" style={{ background: T.bg, borderColor: T.border, color: T.textMuted }}>
            No On-Premise .lic licenses issued yet.
          </p>
        ) : (
          <div className="space-y-2">
            {licenses.map((lic) => (
              <div key={lic.licenseId} className="p-3.5 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs" style={{ background: T.bg, borderColor: T.border }}>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold" style={{ color: T.textPrimary }}>{lic.customerName}</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded" style={{ background: T.surfaceHigh, color: T.textMuted }}>{lic.licenseId}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-black" style={{
                      background: lic.status === 'ACTIVE' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                      color: lic.status === 'ACTIVE' ? '#10B981' : '#EF4444',
                    }}>
                      {lic.status}
                    </span>
                    <span className="text-[10px] font-bold" style={{ color: T.primary }}>{lic.planCode} · {lic.maxUsers} seats</span>
                  </div>
                  <p className="text-[11px] font-mono break-all" style={{ color: T.textMuted }}>
                    Inst: {lic.installationId} · Expires: {lic.expiresAt ? new Date(lic.expiresAt).toLocaleDateString('en-IN') : '-'}
                    {lic.lastHeartbeatAt ? ` · Last Sync: ${new Date(lic.lastHeartbeatAt).toLocaleString('en-IN')} (${lic.lastReportedUsers ?? '?'} users)` : ' · No sync yet'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button type="button" disabled={saving} onClick={() => handleReissue(lic.licenseId, 365)} className="px-3 py-1 rounded-lg font-bold cursor-pointer" style={{ background: T.primaryDim, color: T.primary }}>
                    Renew +1Yr &amp; .lic
                  </button>
                  <button type="button" disabled={saving} onClick={() => handleRevokeToggle(lic)} className="px-3 py-1 rounded-lg font-bold cursor-pointer" style={{
                    background: lic.revoked ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                    color: lic.revoked ? '#10B981' : '#EF4444',
                  }}>
                    {lic.revoked ? 'Restore' : 'Revoke'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
