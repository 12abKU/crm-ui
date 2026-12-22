import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import { T, getThemeName, getPaletteName, applyAppearanceConfig } from './constants/theme'
import ApiErrorToast from './components/ui/ApiErrorToast'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { setPermissions, updateCompanyStatus, setEntitlements, signOut } from './store/authSlice'
import { getTenantEntitlements } from './api/billing'
import { ROUTE_FEATURE_MAP, isAnyFeatureEnabled, isFeatureEnabled, resolveFeatureMeta } from './utils/licensing'
import api from './api'
const Login = lazy(() => import('./pages/Login'))
const SsoCallback = lazy(() => import('./pages/SsoCallback'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Accounts = lazy(() => import('./pages/Accounts'))
const Contacts = lazy(() => import('./pages/Contacts'))
const Deals = lazy(() => import('./pages/Deals'))
const Leads = lazy(() => import('./pages/Leads'))
const LeadProfile = lazy(() => import('./pages/LeadProfile'))
const Activities = lazy(() => import('./pages/Activities'))
const AccountProfile = lazy(() => import('./pages/AccountProfile'))
const ContactProfile = lazy(() => import('./pages/ContactProfile'))
const Profile = lazy(() => import('./pages/Profile'))
const Settings = lazy(() => import('./pages/Settings'))
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage'))
const DataExportPage = lazy(() => import('./pages/DataExportPage'))
const ErpPage = lazy(() => import('./pages/ErpPage'))
const Calendar = lazy(() => import('./pages/Calendar'))
const Conversations = lazy(() => import('./pages/Conversations'))
const Calls = lazy(() => import('./pages/Calls'))
const PlatformDashboard = lazy(() => import('./pages/PlatformDashboard'))
const ActivityProfile = lazy(() => import('./pages/ActivityProfile'))
const AgentProfile = lazy(() => import('./pages/AgentProfile'))
const PlatformProfile = lazy(() => import('./pages/PlatformProfile'))
const PlatformTickets = lazy(() => import('./pages/PlatformTickets'))
const PlatformBridgesPage = lazy(() => import('./pages/PlatformBridgesPage'))
const Support = lazy(() => import('./pages/Support'))
const AuditLogPage = lazy(() => import('./pages/AuditLogPage'))
const DeDuplicationPage = lazy(() => import('./pages/DeDuplicationPage'))
const DataMigration = lazy(() => import('./pages/DataMigration'))
const DocumentList = lazy(() => import('./pages/DocumentList'))
const PrivacyCompliance = lazy(() => import('./pages/PrivacyCompliance'))
const Org = lazy(() => import('./pages/Org'))
const Forecasting = lazy(() => import('./pages/Forecasting'))
const ManufacturingPage = lazy(() => import('./pages/ManufacturingPage'))
import { useWebSocket } from './hooks/useWebSocket'
import WebSocketToast from './components/ui/WebSocketToast'
import ImportProgressToast from './components/ui/ImportProgressToast'
import TrialUpgradePopup from './components/ui/TrialUpgradePopup'
import UpgradeModal from './components/ui/UpgradeModal'
import LicenseBanner from './components/ui/LicenseBanner'
import PwaManager from './components/ui/PwaManager'
import { DialogProvider } from './contexts/DialogContext'


function WebSocketManager() {
  const token = useSelector(state => state.auth.token)
  const dispatch = useDispatch()
  const navigate = useNavigate()
  useWebSocket(token)

  useEffect(() => {
    const onSessionReplaced = (e) => {
      const reason =
        e?.detail?.message ||
        'You were signed out because your account was logged in from another device.'
      sessionStorage.setItem('logoutReason', reason)
      dispatch(signOut())
      navigate('/login', { replace: true })
    }
    window.addEventListener('crm-session-replaced', onSessionReplaced)
    return () => window.removeEventListener('crm-session-replaced', onSessionReplaced)
  }, [dispatch, navigate])

  return null
}
import { registerServiceWorkerAndSubscribe } from './utils/pushNotifications'

function PushNotificationManager() {
  const token = useSelector(state => state.auth.token)
  useEffect(() => {
    if (token) {
      registerServiceWorkerAndSubscribe()
    }
  }, [token])
  return null
}

function DesktopNotificationManager() {
  const token = useSelector(state => state.auth.token)
  const navigate = useNavigate()

  useEffect(() => {
    if (!token) return

    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }

    const handleNotification = (event) => {
      const notif = event.detail
      if (!notif) return

      if (document.visibilityState === 'hidden' || !document.hasFocus()) {
        if ('Notification' in window && Notification.permission === 'granted') {
          const title = notif.title || 'CRM Notification'
          const options = {
            body: notif.body || '',
            icon: '/favicon.ico',
            badge: '/favicon.ico',
            tag: notif.id ? `notif-${notif.id}` : undefined,
          }
          const notification = new Notification(title, options)

          notification.onclick = (e) => {
            e.preventDefault()
            window.focus()
            notification.close()

            if (notif.type === 'MENTION') {
              if (notif.dealId) {
                navigate(`/deals?dealId=${notif.dealId}&tab=notes`)
              } else if (notif.contactId) {
                navigate(`/contacts/${notif.contactId}?tab=notes`)
              } else if (notif.leadId) {
                navigate(`/leads?leadId=${notif.leadId}&tab=notes`)
              }
            } else if (notif.type === 'ACTIVITY_REMINDER' && notif.activityId) {
              navigate(`/activities?highlight=${notif.activityId}`)
            } else if (notif.ticketId) {
              navigate('/support', { state: { openTicketId: notif.ticketId } })
            } else {
              navigate('/')
            }
          }
        }
      }
    }

    window.addEventListener('crm-notification', handleNotification)
    return () => {
      window.removeEventListener('crm-notification', handleNotification)
    }
  }, [token, navigate])

  return null
}

function PermissionLoader() {
  const token = useSelector(state => state.auth.token)
  const dispatch = useDispatch()
  useEffect(() => {
    if (!token) return
    api.get('/api/permissions/me')
      .then(r => dispatch(setPermissions(r.data)))
      .catch(() => { })
  }, [token, dispatch])
  return null
}

function CompanyStatusLoader() {
  const token = useSelector(state => state.auth.token)
  const role = useSelector(state => state.auth.role)
  const dispatch = useDispatch()

  useEffect(() => {
    if (!token || role === 'SUPER_ADMIN') return
    const load = () => {
      api.get('/api/user/profile')
        .then(r => {
          if (r.data) {
            dispatch(updateCompanyStatus({
              companyStatus: r.data.companyStatus,
              trialEndsAt: r.data.trialEndsAt
            }))
          }
        })
        .catch(() => { })
      getTenantEntitlements()
        .then(data => dispatch(setEntitlements(data)))
        .catch(() => { })
    }
    load()
    window.addEventListener('crm-entitlements-updated', load)
    return () => window.removeEventListener('crm-entitlements-updated', load)
  }, [token, role, dispatch])

  return null
}

import { setDealPipelines, setLeadPipelines } from './store/pipelineSlice'
import AppIcon from './components/ui/AppIcon'

function PipelineStagesLoader() {
  const token = useSelector(state => state.auth.token)
  const dispatch = useDispatch()
  useEffect(() => {
    if (!token) return
    const loadPipelines = () => {
      api.get('/api/pipelines?entityType=DEAL')
        .then(r => {
          if (Array.isArray(r.data) && r.data.length > 0) {
            const list = r.data.filter(p => p.name !== 'Partnership Pipeline')
            dispatch(setDealPipelines(list.length > 0 ? list : r.data))
          }
        })
        .catch(() => {})

      api.get('/api/pipelines?entityType=LEAD')
        .then(r => {
          if (Array.isArray(r.data) && r.data.length > 0) {
            dispatch(setLeadPipelines(r.data))
          }
        })
        .catch(() => {})
    }
    loadPipelines()
    window.addEventListener('crm-pipelines-updated', loadPipelines)
    return () => window.removeEventListener('crm-pipelines-updated', loadPipelines)
  }, [token, dispatch])
  return null
}

const FeatureRouteGate = ({ featureKey, anyOf, children }) => {
  const entitlements = useSelector(state => state.auth.entitlements)
  const role = useSelector(state => state.auth.role)
  const navigate = useNavigate()
  const isAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN'
  const allowed = anyOf?.length ? isAnyFeatureEnabled(entitlements, anyOf) : isFeatureEnabled(entitlements, featureKey)
  if (!featureKey || role === 'SUPER_ADMIN' || allowed) {
    return children
  }
  const meta = resolveFeatureMeta(entitlements, featureKey)
  return (
    <div className="p-6 sm:p-10 flex items-center justify-center flex-1">
      <div className="w-full max-w-md rounded-2xl p-6 border text-center space-y-4" style={{ background: T.surface, borderColor: T.border }}>
        <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center" style={{ background: T.primaryDim, color: T.primary }}>
          <AppIcon name="workspace_premium" className="text-[26px]" />
        </div>
        <h2 className="text-lg font-black" style={{ color: T.textPrimary }}>Upgrade Required to Use {meta.label}</h2>
        <p className="text-xs leading-relaxed" style={{ color: T.textSecondary }}>
          You have to upgrade your subscription plan ({entitlements?.planName || 'Current Plan'}) to use {meta.label}.
        </p>
        {isAdmin ? (
          <button type="button" onClick={() => navigate('/settings?tab=billing')} className="w-full py-2.5 px-4 rounded-xl text-xs font-extrabold text-white cursor-pointer" style={{ background: T.primary }}>
            Upgrade Plan in Billing
          </button>
        ) : (
          <p className="text-xs font-semibold" style={{ color: T.textMuted }}>
            Please ask your Company Administrator to upgrade your plan.
          </p>
        )}
      </div>
    </div>
  )
}

const CrmLayout = ({ children }) => {
  const token = useSelector(state => state.auth.token)
  const role = useSelector(state => state.auth.role)
  const { pathname } = useLocation()
  if (!token) return <Navigate to="/login" />
  if (role === 'SUPER_ADMIN') return <Navigate to="/platform" />
  const matchedKey = Object.keys(ROUTE_FEATURE_MAP).find(p => pathname === p || pathname.startsWith(p + '/'))
  const matchedCfg = matchedKey ? ROUTE_FEATURE_MAP[matchedKey] : null
  const featureKey = matchedCfg ? matchedCfg.key : null
  return (
    <div className="flex h-dvh overflow-hidden" style={{ background: T.bg }}>
      <Sidebar />
      <div className="pl-0 md:pl-64 flex-1 flex flex-col min-w-0 min-h-0 overflow-x-hidden overflow-y-auto">
        <LicenseBanner />
        <FeatureRouteGate featureKey={featureKey} anyOf={matchedCfg?.anyOf}>
          {children}
        </FeatureRouteGate>
        <TrialUpgradePopup />
      </div>
    </div>
  )
}

const PlatformLayout = ({ children }) => {
  const token = useSelector(state => state.auth.token)
  const role = useSelector(state => state.auth.role)
  if (!token) return <Navigate to="/login" />
  if (role !== 'SUPER_ADMIN') return <Navigate to="/" />
  return (
    <div className="flex h-dvh overflow-hidden" style={{ background: T.bg }}>
      <Sidebar />
      <div className="pl-0 md:pl-64 flex-1 flex flex-col min-w-0 min-h-0 overflow-x-hidden overflow-y-auto">{children}</div>
    </div>
  )
}

// Forces remount when navigating between different /:id route types
// e.g. /activities/5 → /accounts/1 gets a different key so React fully remounts
function RouteKey({ prefix, children }) {
  const { pathname } = useLocation()
  const isMatch = pathname.startsWith(prefix)
  return <div key={isMatch ? pathname : undefined} style={{ display: 'contents' }}>{children}</div>
}

export default function App() {
  const [themeState, setThemeState] = useState(() => ({
    mode: getThemeName(),
    palette: getPaletteName()
  }))

  useEffect(() => {
    applyAppearanceConfig()
    const handler = () => {
      setThemeState({
        mode: getThemeName(),
        palette: getPaletteName()
      })
      applyAppearanceConfig()
    }
    window.addEventListener('crm-theme-changed', handler)
    window.addEventListener('crm-appearance-changed', handler)
    return () => {
      window.removeEventListener('crm-theme-changed', handler)
      window.removeEventListener('crm-appearance-changed', handler)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--crm-bg', T.bg)
    root.style.setProperty('--crm-surface', T.surface)
    root.style.setProperty('--crm-surface-raised', T.surfaceRaised || T.surface)
    root.style.setProperty('--crm-surface-high', T.surfaceHigh || T.surface)
    root.style.setProperty('--crm-border', T.border)
    root.style.setProperty('--crm-border-subtle', T.borderSubtle || T.border)
    root.style.setProperty('--crm-border-hover', T.borderHover || T.primary)
    root.style.setProperty('--crm-text', T.textPrimary)
    root.style.setProperty('--crm-text-secondary', T.textSecondary)
    root.style.setProperty('--crm-text-muted', T.textMuted)
    root.style.setProperty('--crm-primary', T.primary)
    root.style.setProperty('--crm-primary-hover', T.primaryHover)
    root.style.setProperty('--crm-primary-dim', T.primaryDim)
    root.style.setProperty('--crm-primary-faint', T.primaryFaint)
    root.style.setProperty('--crm-primary-text', T.primaryText)
    root.style.setProperty('--crm-sidebar', T.sidebar)
    root.style.setProperty('--crm-sidebar-raised', T.sidebarRaised || T.sidebar)
    root.style.setProperty('--crm-sidebar-border', T.sidebarBorder)
    root.style.setProperty('--crm-sidebar-text', T.sidebarText)

    if (themeState.mode === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta && T.primary) {
      themeMeta.setAttribute('content', T.primary)
    }
  }, [themeState])

  return (
    <DialogProvider>
      <BrowserRouter>
        <PwaManager />
        <ApiErrorToast />
        <UpgradeModal />
      <WebSocketToast />
      <ImportProgressToast />
      <PermissionLoader />
      <CompanyStatusLoader />
      <PipelineStagesLoader />
      <WebSocketManager />
      <PushNotificationManager />
      <DesktopNotificationManager />
      <Suspense fallback={<div className="flex h-screen items-center justify-center text-sm font-bold" style={{ color: T.textMuted }}>Loading…</div>}>
      <Routes>

        <Route path="/login" element={<Login />} />
        <Route path="/sso" element={<SsoCallback />} />
        <Route path="/platform" element={<PlatformLayout><PlatformDashboard /></PlatformLayout>} />
        <Route path="/platform/profile" element={<PlatformLayout><PlatformProfile /></PlatformLayout>} />
        <Route path="/platform/tickets" element={<PlatformLayout><PlatformTickets /></PlatformLayout>} />
        <Route path="/platform/bridges" element={<PlatformLayout><PlatformBridgesPage /></PlatformLayout>} />

        <Route path="/" element={<CrmLayout><Dashboard /></CrmLayout>} />
        <Route path="/accounts" element={<CrmLayout><Accounts /></CrmLayout>} />
        <Route path="/accounts/:id" element={<CrmLayout><AccountProfile /></CrmLayout>} />
        <Route path="/contacts" element={<CrmLayout><Contacts /></CrmLayout>} />
        <Route path="/contacts/:id" element={<CrmLayout><ContactProfile /></CrmLayout>} />
        <Route path="/deals" element={<CrmLayout><Deals /></CrmLayout>} />
        <Route path="/forecasting" element={<CrmLayout><Forecasting /></CrmLayout>} />
        <Route path="/manufacturing" element={<CrmLayout><ManufacturingPage /></CrmLayout>} />
        <Route path="/leads" element={<CrmLayout><Leads /></CrmLayout>} />
        <Route path="/leads/:id" element={<CrmLayout><LeadProfile /></CrmLayout>} />
        <Route path="/activities" element={<CrmLayout><Activities /></CrmLayout>} />
        <Route path="/activities/:id" element={<CrmLayout><ActivityProfile /></CrmLayout>} />
        <Route path="/calendar" element={<CrmLayout><Calendar /></CrmLayout>} />
        <Route path="/profile" element={<CrmLayout><Profile /></CrmLayout>} />
        <Route path="/settings" element={<CrmLayout><Settings /></CrmLayout>} />
        <Route path="/integrations" element={<CrmLayout><IntegrationsPage /></CrmLayout>} />
        <Route path="/export" element={<CrmLayout><DataExportPage /></CrmLayout>} />
        <Route path="/erp" element={<CrmLayout><ErpPage /></CrmLayout>} />
        <Route path="/conversations" element={<CrmLayout><Conversations /></CrmLayout>} />
        <Route path="/calls" element={<CrmLayout><Calls /></CrmLayout>} />
        <Route path="/team/:id" element={<CrmLayout><AgentProfile /></CrmLayout>} />
        <Route path="/org" element={<CrmLayout><Org /></CrmLayout>} />
        <Route path="/support" element={<CrmLayout><Support /></CrmLayout>} />
        <Route path="/audit-log" element={<CrmLayout><AuditLogPage /></CrmLayout>} />
        <Route path="/de-duplication" element={<CrmLayout><DeDuplicationPage /></CrmLayout>} />
        <Route path="/migration" element={<CrmLayout><DataMigration /></CrmLayout>} />
        <Route path="/documents" element={<CrmLayout><DocumentList /></CrmLayout>} />
        <Route path="/privacy" element={<CrmLayout><PrivacyCompliance /></CrmLayout>} />


        <Route path="*" element={<SmartRedirect />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
    </DialogProvider>
  )
}

function SmartRedirect() {
  const role = useSelector(state => state.auth.role)
  const token = useSelector(state => state.auth.token)
  if (!token) return <Navigate to="/login" />
  if (role === 'SUPER_ADMIN') return <Navigate to="/platform" />
  return <Navigate to="/" />
}