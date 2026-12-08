import { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import { T } from '../../constants/theme'
import { resolveFeatureMeta } from '../../utils/licensing'

export default function UpgradeModal() {
  const navigate = useNavigate()
  const { entitlements, role } = useSelector((state) => state.auth)
  const isAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN'
  const [payload, setPayload] = useState(null)

  useEffect(() => {
    const handler = (e) => {
      setPayload(e.detail || {})
    }
    window.addEventListener('crm-upgrade-required', handler)
    return () => window.removeEventListener('crm-upgrade-required', handler)
  }, [])

  if (!payload) return null

  const meta = payload.featureKey
    ? resolveFeatureMeta(entitlements, payload.featureKey, payload.featureLabel)
    : null
  const isQuota = payload.reason === 'quota'
  const featureTitle = meta?.label || payload.featureLabel || 'this feature'
  const title = isQuota
    ? 'Workspace Plan Limit Reached'
    : `Upgrade Required to Use ${featureTitle}`
  const bodyText =
    payload.message ||
    (isQuota
      ? `Your ${entitlements?.planName || 'current'} plan quota is full. Upgrade your subscription or add seats to continue.`
      : `You have to upgrade your subscription plan to use ${featureTitle}.`)

  const handleUpgrade = () => {
    setPayload(null)
    navigate('/settings?tab=billing')
  }

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && setPayload(null)}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 space-y-5 border shadow-2xl"
        style={{ background: T.surface, borderColor: T.border }}
      >
        <div className="flex items-start gap-3">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: T.primaryDim, color: T.primary }}
          >
            <span className="material-symbols-outlined text-[24px]">
              {isQuota ? 'group_add' : 'workspace_premium'}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-black leading-snug" style={{ color: T.textPrimary }}>
              {title}
            </h3>
            {entitlements?.planName && (
              <span
                className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider"
                style={{ background: T.surfaceHigh, color: T.textMuted }}
              >
                Current Plan: {entitlements.planName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPayload(null)}
            className="p-1 rounded-lg cursor-pointer"
            style={{ color: T.textMuted }}
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <p className="text-sm leading-relaxed" style={{ color: T.textSecondary }}>
          {bodyText}
        </p>

        {meta?.description && !isQuota && (
          <div
            className="p-3 rounded-xl text-xs border"
            style={{ background: T.bg, borderColor: T.border, color: T.textMuted }}
          >
            {meta.description}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {isAdmin ? (
            <button
              type="button"
              onClick={handleUpgrade}
              className="flex-1 py-2.5 px-4 rounded-xl text-xs font-extrabold text-white cursor-pointer"
              style={{ background: T.primary }}
            >
              Upgrade Plan in Billing
            </button>
          ) : (
            <div
              className="flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold text-center border"
              style={{ background: T.bg, borderColor: T.border, color: T.textSecondary }}
            >
              Please ask your Company Administrator to upgrade your workspace plan.
            </div>
          )}
          <button
            type="button"
            onClick={() => setPayload(null)}
            className="py-2.5 px-4 rounded-xl text-xs font-bold cursor-pointer border"
            style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
