import { useState } from 'react'
import { T } from '../../constants/theme'
import { activateOnPremLicense, syncOnPremLease } from '../../api/billing'
import AppIcon from '../ui/AppIcon'

export default function OnPremActivationPanel({ status, onActivated }) {
  const [tokenInput, setTokenInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [msg, setMsg] = useState(null)

  const onPrem = status?.onPrem || {}
  const installId = status?.installationId || onPrem.installationId || ''

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setTokenInput(text)
    await submitActivation(text)
  }

  const submitActivation = async (rawContent = tokenInput) => {
    if (!rawContent || !rawContent.trim()) {
      setMsg({ type: 'error', text: 'Please select a .lic file or paste your signed license key.' })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const res = await activateOnPremLicense(rawContent.trim())
      setTokenInput('')
      setMsg({
        type: 'success',
        text: `Activated On-Premise license ${res.licenseId || ''} for ${res.customerName || 'this server'}.`,
      })
      await onActivated?.()
    } catch (err) {
      setMsg({ type: 'error', text: err?.response?.data?.message || 'License activation failed.' })
    } finally {
      setBusy(false)
    }
  }

  const handleSync = async () => {
    setSyncing(true)
    setMsg(null)
    try {
      const res = await syncOnPremLease()
      setMsg({ type: 'success', text: `Synced lease with Control Plane (Status: ${res.status}).` })
      await onActivated?.()
    } catch (err) {
      setMsg({ type: 'error', text: err?.response?.data?.message || 'Control Plane sync failed.' })
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="p-6 rounded-2xl border space-y-5" style={{ background: T.surface, borderColor: T.border }}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-extrabold" style={{ color: T.textPrimary }}>
            On-Premise Self-Hosted License Activation
          </h4>
          <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
            Provide your server&apos;s Installation ID below to receive an Ed25519-signed `.lic` file bound strictly to this instance.
          </p>
        </div>
        {onPrem.connectedControlPlane && onPrem.activated && (
          <button
            type="button"
            disabled={syncing}
            onClick={handleSync}
            className="px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer shrink-0"
            style={{ background: T.primary }}
          >
            {syncing ? 'Syncing Lease...' : 'Sync Lease with Control Plane'}
          </button>
        )}
      </div>

      {/* Strict Server Installation ID */}
      <div className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3" style={{ background: T.bg, borderColor: T.border }}>
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>
            Server Installation ID (Strict Hardware/Instance Binding)
          </p>
          <p className="font-mono text-sm font-black mt-1 break-all" style={{ color: T.primary }}>
            {installId || 'Loading...'}
          </p>
        </div>
        {installId && (
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(installId)
              setMsg({ type: 'success', text: 'Copied Installation ID to clipboard.' })
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer shrink-0"
            style={{ borderColor: T.border, background: T.surface, color: T.textPrimary }}
          >
            Copy Installation ID
          </button>
        )}
      </div>

      {(status?.lockReason || onPrem.lockReason) && (
        <div className="p-4 rounded-xl border text-xs font-bold" style={{ background: 'rgba(239,68,68,0.08)', borderColor: '#EF4444', color: '#EF4444' }}>
          {status?.lockReason || onPrem.lockReason}
        </div>
      )}

      {msg && (
        <div className="p-3 rounded-xl border text-xs font-bold" style={{
          background: msg.type === 'error' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
          borderColor: msg.type === 'error' ? '#EF4444' : '#10B981',
          color: msg.type === 'error' ? '#EF4444' : '#10B981',
        }}>
          {msg.text}
        </div>
      )}

      {/* Upload .lic file or paste key */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <label className="p-5 rounded-xl border border-dashed flex flex-col items-center justify-center text-center gap-2 cursor-pointer" style={{ borderColor: T.primary + '60', background: T.bg }}>
          <AppIcon name="upload_file" className="text-[28px]" style={{ color: T.primary }} />
          <span className="text-xs font-extrabold" style={{ color: T.textPrimary }}>Upload Signed `.lic` File</span>
          <span className="text-[11px]" style={{ color: T.textMuted }}>Supports `IINVENTIVE_CRM_LIC_V1` `.lic` or `.json`</span>
          <input type="file" accept=".lic,.json,.txt" onChange={handleFileUpload} className="hidden" />
        </label>

        <div className="space-y-2">
          <label className="block text-xs font-bold" style={{ color: T.textMuted }}>Or Paste Signed License Key (`IINV1...`)</label>
          <textarea
            rows={3}
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="IINV1.eyJ..."
            className="w-full px-3 py-2 rounded-xl border font-mono text-xs"
            style={{ background: T.bg, borderColor: T.border, color: T.textPrimary }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => submitActivation()}
            className="w-full py-2.5 rounded-xl text-xs font-extrabold text-white cursor-pointer"
            style={{ background: T.primary }}
          >
            {busy ? 'Verifying Signature...' : 'Activate Signed License'}
          </button>
        </div>
      </div>

      {onPrem.activated && (
        <div className="p-4 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs" style={{ background: T.bg, borderColor: T.border }}>
          <div>
            <span className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>License ID</span>
            <p className="font-mono font-bold mt-0.5" style={{ color: T.textPrimary }}>{onPrem.licenseId}</p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Customer</span>
            <p className="font-bold mt-0.5" style={{ color: T.textPrimary }}>{onPrem.customerName}</p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Expires At</span>
            <p className="font-bold mt-0.5" style={{ color: T.textPrimary }}>{onPrem.expiresAt ? new Date(onPrem.expiresAt).toLocaleDateString('en-IN') : '-'}</p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Mode / Lease</span>
            <p className="font-bold mt-0.5" style={{ color: T.textPrimary }}>{onPrem.deploymentType === 'ON_PREM_OFFLINE' ? 'Air-Gapped Offline' : 'Connected Lease'}</p>
          </div>
        </div>
      )}
    </div>
  )
}
