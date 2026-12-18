import { useState, useEffect } from 'react'
import { useSelector } from 'react-redux'
import { useSearchParams, useNavigate } from 'react-router-dom'
import TopBar from '../components/TopBar'
import AgentSettings from '../components/settings/AgentSettings'
import AdminSettings from '../components/settings/AdminSettings'
import SuperAdminSettings from '../components/settings/SuperAdminSettings'
import EmailTemplatesSettings from '../components/settings/EmailTemplatesSettings'
import AutomatedSequencesSettings from '../components/settings/AutomatedSequencesSettings'
import PipelineSettings from '../components/settings/PipelineSettings'
import AgentManagementSettings from '../components/settings/AgentManagementSettings'
import CustomFieldsSettings from '../components/settings/CustomFieldsSettings'
import ThemeAppearanceSettings from '../components/settings/ThemeAppearanceSettings'
import BillingSettings from '../components/settings/BillingSettings'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import { T } from '../constants/theme'
import { SETTINGS_TAB_FEATURE_MAP, isFeatureEnabled, resolveFeatureMeta, triggerUpgradePrompt } from '../utils/licensing'
import AppIcon from '../components/ui/AppIcon'

// -- Role metadata (unchanged) ---------------------------------
const ROLE_META = {
    SUPER_ADMIN: {
        icon: 'shield_person',
        label: 'Super Admin Settings',
        description: 'Full control over users, roles, and system configuration',
        accent: T.superAdminColor,
        accentBg: T.superAdminDim,
        gradient: 'linear-gradient(135deg, #1e1033 0%, #2d1b69 55%, #1a0f40 100%)',
    },
    COMPANY_SUPER_ADMIN: {
        icon: 'shield_person',
        label: 'Company Super Admin Settings',
        description: 'Supreme control over company hierarchy, agents, and configuration',
        accent: '#F59E0B',
        accentBg: 'rgba(245, 158, 11, 0.15)',
        gradient: 'linear-gradient(135deg, #2b1d06 0%, #452b03 55%, #1f1402 100%)',
    },
    ADMIN: {
        icon: 'admin_panel_settings',
        label: 'Admin Settings',
        description: 'Manage your team agents and your own profile',
        accent: T.primary,
        accentBg: T.primaryDim,
        gradient: `linear-gradient(135deg, ${T.heroBgFrom} 0%, ${T.heroBgMid} 55%, ${T.heroBgTo} 100%)`,
    },
    AGENT: {
        icon: 'manage_accounts',
        label: 'My Settings',
        description: 'Manage your profile and view your permissions',
        accent: T.success,
        accentBg: T.successDim,
        gradient: 'linear-gradient(135deg, #052e16 0%, #14532d 55%, #052e16 100%)',
    },
}

const ROLE_BADGE = {
    SUPER_ADMIN: { bg: T.superAdminDim, color: T.superAdminLight, label: 'Super Admin' },
    COMPANY_SUPER_ADMIN: { bg: 'rgba(245, 158, 11, 0.12)', color: '#F59E0B', label: '👑 Company Super Admin' },
    ADMIN:       { bg: T.primaryDim,             color: T.primary,  label: 'Admin' },
    AGENT:       { bg: T.successDim,             color: T.success,  label: 'Agent' },
}

const TAB_REDIRECTS = {
    erp: '/erp',
    tally: '/erp',
    integrations: '/integrations',
    data_export: '/export',
    data_migration: '/migration',
}

export default function Settings() {
    const role = useSelector(state => state.auth.role)
    const entitlements = useSelector(state => state.auth.entitlements)
    const meta = ROLE_META[role] || ROLE_META.AGENT
    const badge = ROLE_BADGE[role] || ROLE_BADGE.AGENT
    const navigate = useNavigate()
    const [searchParams, setSearchParams] = useSearchParams()
    const tabParam = searchParams.get('tab')
    const [activeTab, setActiveTab] = useState(
        TAB_REDIRECTS[tabParam] ? 'general' : (tabParam || 'general')
    )

    useEffect(() => {
        if (tabParam && TAB_REDIRECTS[tabParam]) {
            navigate(TAB_REDIRECTS[tabParam], { replace: true })
            return
        }
        if (tabParam) {
            setActiveTab(tabParam)
        }
    }, [tabParam, navigate])

    const handleTabClick = (tabId) => {
        const mapped = role !== 'SUPER_ADMIN' ? SETTINGS_TAB_FEATURE_MAP[tabId] : null
        if (mapped && !isFeatureEnabled(entitlements, mapped.key)) {
            const meta = resolveFeatureMeta(entitlements, mapped.key, mapped.label)
            triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
            return
        }
        setActiveTab(tabId)
        setSearchParams({ tab: tabId }, { replace: true })
    }

    const isAdminOrAbove = role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'COMPANY_SUPER_ADMIN'
    const isCompanyAdmin = role === 'ADMIN' || role === 'COMPANY_SUPER_ADMIN'

    const tabGroups = [
        {
            heading: 'Workspace',
            items: [
                { id: 'general', label: 'General', icon: 'settings' },
                { id: 'appearance', label: 'Appearance', icon: 'palette' },
                ...(isCompanyAdmin ? [{ id: 'billing', label: 'Billing & License', icon: 'credit_card' }] : []),
            ],
        },
        {
            heading: 'Sales & Automation',
            items: [
                ...(isAdminOrAbove ? [
                    { id: 'agents', label: 'Team Members', icon: 'manage_accounts' },
                    { id: 'pipeline', label: 'Pipelines & Stages', icon: 'linear_scale' },
                    { id: 'custom_fields', label: 'Custom Fields', icon: 'extension' },
                ] : []),
                { id: 'templates', label: 'Email Templates', icon: 'mail' },
                { id: 'sequences', label: 'Automations', icon: 'bolt' },
            ],
        },
    ].filter(g => g.items.length > 0)

    const renderPanel = () => {
        const mappedTab = role !== 'SUPER_ADMIN' ? SETTINGS_TAB_FEATURE_MAP[activeTab] : null
        if (mappedTab && !isFeatureEnabled(entitlements, mappedTab.key)) {
            const meta = resolveFeatureMeta(entitlements, mappedTab.key, mappedTab.label)
            return (
                <div className="p-8 text-center rounded-2xl border space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                    <h3 className="text-base font-black" style={{ color: T.textPrimary }}>Upgrade Required to Use {meta.label}</h3>
                    <p className="text-xs" style={{ color: T.textSecondary }}>
                        You have to upgrade your subscription plan to use {meta.label}.
                    </p>
                    {isCompanyAdmin && (
                        <button type="button" onClick={() => handleTabClick('billing')} className="px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer" style={{ background: T.primary }}>
                            Upgrade Plan in Billing
                        </button>
                    )}
                </div>
            )
        }
        if (activeTab === 'appearance') return <ThemeAppearanceSettings />
        if (activeTab === 'templates') return <EmailTemplatesSettings />
        if (activeTab === 'sequences') return <AutomatedSequencesSettings />
        if (activeTab === 'pipeline') return <PipelineSettings />
        if (activeTab === 'custom_fields') return <CustomFieldsSettings />
        if (activeTab === 'agents') return <AgentManagementSettings />
        if (activeTab === 'billing') {
            if (!isCompanyAdmin) {
                return (
                    <div className="p-8 text-center rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                        <p className="text-sm font-bold" style={{ color: T.error }}>
                            Access Denied: Subscription and billing management is restricted to Company Administrators.
                        </p>
                    </div>
                )
            }
            return <BillingSettings />
        }
        if (role === 'SUPER_ADMIN') return <SuperAdminSettings />
        if (isCompanyAdmin) return <AdminSettings />
        return <AgentSettings />
    }

    return (
        <div>
            <TopBar />
            <main className="p-4 sm:p-8 min-w-0">

                {/* ── Hero Banner ──────────────────── */}
                <PageHeroBanner
                    icon={meta.icon}
                    title={meta.label}
                    subtitle={meta.description}
                    badge={badge.label}
                    gradient={meta.gradient}
                />

                {/* ── Two-Column Clean Settings Layout (Zero Horizontal Scroll) ──────────────── */}
                <div className="flex flex-col lg:flex-row gap-6 items-start">
                    <aside
                        aria-label="Settings sections"
                        className="w-full lg:w-60 shrink-0 rounded-2xl border p-3 space-y-4 lg:sticky lg:top-20"
                        style={{
                            background: T.surface,
                            borderColor: T.border,
                            boxShadow: '0 4px 20px -4px rgba(0, 0, 0, 0.04)',
                        }}
                    >
                        {tabGroups.map((group) => (
                            <div key={group.heading}>
                                <p
                                    className="px-2.5 mb-1.5 text-[10px] font-black uppercase tracking-[0.12em]"
                                    style={{ color: T.textMuted }}
                                >
                                    {group.heading}
                                </p>
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1">
                                    {group.items.map((tab) => {
                                        const active = activeTab === tab.id
                                        return (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => handleTabClick(tab.id)}
                                                className={`flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl font-bold text-xs sm:text-[13px] text-left transition-all duration-150 cursor-pointer ${
                                                    active ? 'shadow-sm' : 'hover:opacity-90'
                                                }`}
                                                style={{
                                                    background: active ? T.primary : 'transparent',
                                                    color: active ? '#FFFFFF' : T.textSecondary,
                                                    border: active ? `1px solid ${T.primary}` : '1px solid transparent',
                                                    boxShadow: active ? `0 6px 14px -4px ${T.primary}45` : 'none',
                                                }}
                                            >
                                                <AppIcon
                                                    name={tab.icon}
                                                    className="text-[17px] shrink-0"
                                                    style={{ color: active ? '#FFFFFF' : T.textMuted }}
                                                />
                                                <span className="truncate">{tab.label}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        ))}
                    </aside>

                    <div className="flex-1 min-w-0 w-full">
                        {renderPanel()}
                    </div>
                </div>
            </main>
        </div>
    )
}

