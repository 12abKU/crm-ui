import { useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import { T } from '../../constants/theme'
import AppIcon from './AppIcon'

export default function LicenseBanner() {
  const navigate = useNavigate()
  const { entitlements, role } = useSelector((state) => state.auth)
  if (!entitlements || role === 'SUPER_ADMIN') return null

  const isAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN'
  const {
    isReadOnlyLocked,
    inGracePeriod,
    graceDaysLeft,
    graceUntil,
    renewalReminder,
    renewalDaysLeft,
    currentEnd,
    planName,
    deploymentMode,
    lockReason,
  } = entitlements

  if (!isReadOnlyLocked && !inGracePeriod && !renewalReminder) {
    return null
  }

  let bg = 'rgba(59,130,246,0.10)'
  let border = 'rgba(59,130,246,0.35)'
  let color = '#2563EB'
  let icon = 'event_upcoming'
  let text = `Your ${planName || 'subscription'} renews in ${renewalDaysLeft} day(s) (${currentEnd ? new Date(currentEnd).toLocaleDateString('en-IN') : ''}).`

  if (inGracePeriod) {
    bg = 'rgba(245,158,11,0.12)'
    border = 'rgba(245,158,11,0.40)'
    color = '#D97706'
    icon = 'warning'
    text = `Payment overdue — Grace period ends in ${graceDaysLeft} day(s) (${graceUntil ? new Date(graceUntil).toLocaleDateString('en-IN') : ''}). Renew to avoid read-only lock.`
  }

  if (isReadOnlyLocked) {
    bg = 'rgba(239,68,68,0.12)'
    border = 'rgba(239,68,68,0.40)'
    color = '#DC2626'
    icon = 'lock'
    text =
      deploymentMode === 'ON_PREM' && lockReason
        ? lockReason
        : 'Subscription expired past its grace period. CRM is in read-only mode until renewed.'
  }

  const ctaLabel =
    deploymentMode === 'ON_PREM'
      ? 'Activate / Renew .lic'
      : isReadOnlyLocked || inGracePeriod
        ? 'Renew Now'
        : 'Manage Billing'

  return (
    <div
      className="mx-3 sm:mx-4 md:mx-8 mt-3 px-4 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"
      style={{ background: bg, borderColor: border, color }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AppIcon name={icon} className="text-[16px] shrink-0" />
        <span className="break-words">{text}</span>
      </div>
      {isAdmin && (
        <button
          type="button"
          onClick={() => navigate('/settings?tab=billing')}
          className="px-3 py-1 rounded-lg text-[11px] font-extrabold text-white shrink-0 cursor-pointer"
          style={{ background: isReadOnlyLocked ? '#DC2626' : inGracePeriod ? '#D97706' : T.primary }}
        >
          {ctaLabel}
        </button>
      )}
    </div>
  )
}
