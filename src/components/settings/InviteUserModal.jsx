import { useState, useEffect } from 'react'
import { useSelector } from 'react-redux'
import { T } from '../../constants/theme'
import CustomSelect from '../ui/CustomSelect'
import api, { extractApiErrorMessage } from '../../api'
import { triggerUpgradePrompt } from '../../utils/licensing'
import {
    ARCHETYPE_OPTIONS,
    getArchetypeConfig,
    getArchetypePermissionCount,
    ARCHETYPE_PERMISSION_COUNTS,
    TOTAL_SYSTEM_PERMISSIONS,
    ARCHETYPE_DEFAULT_PERMISSIONS,
} from '../../constants/archetypes'
import { PERMISSION_GROUPS } from './PermissionEditor'

const DEFAULT_DESIGNATIONS = [
    'CEO / Founder',
    'Sales Director',
    'Team Lead',
    'Senior Account Executive',
    'Account Executive',
    'SDR / BDR',
    'Customer Success',
]

export default function InviteUserModal({
    onClose,
    onSubmit,
    allowAdminRole = false,
    users: propUsers = [],
    accessPolicy: propPolicy = null,
}) {
    const currentUserRole = useSelector(state => state.auth.role)
    const isCompanySuperAdmin = currentUserRole === 'COMPANY_SUPER_ADMIN' || currentUserRole === 'SUPER_ADMIN'
    const isRegularAdmin = currentUserRole === 'ADMIN'

    // COMPANY_SUPER_ADMIN can invite both ADMIN and AGENT. Regular ADMIN is restricted to AGENT.
    const canInviteAdmin = isCompanySuperAdmin || (allowAdminRole && !isRegularAdmin)

    const [form, setForm] = useState({
        name: '',
        email: '',
        password: '',
        role: 'AGENT',
        archetype: 'STANDARD_REP',
        designation: '',
        managerId: '',
    })
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [designations, setDesignations] = useState(DEFAULT_DESIGNATIONS)
    const [managers, setManagers] = useState(propUsers || [])
    const [policy, setPolicy] = useState(propPolicy)
    const [showPermissionsAccordion, setShowPermissionsAccordion] = useState(false)
    const [customPermissions, setCustomPermissions] = useState(() => {
        const defaults = ARCHETYPE_DEFAULT_PERMISSIONS.STANDARD_REP || []
        const blocked = propPolicy?.blockedPermissions || {}
        return new Set(defaults.filter(p => !blocked[p]))
    })
    const [isCustomOverrides, setIsCustomOverrides] = useState(false)

    const blockedMap = policy?.blockedPermissions || {}
    const filterAllowedPerms = (permList) => new Set((permList || []).filter(p => !blockedMap[p]))

    const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

    const handleRoleChange = (newRole) => {
        setForm(f => {
            let nextArchetype = f.archetype
            if (newRole === 'ADMIN' && f.archetype === 'STANDARD_REP') {
                nextArchetype = 'EXECUTIVE'
            } else if (newRole === 'AGENT' && f.archetype === 'EXECUTIVE') {
                nextArchetype = 'STANDARD_REP'
            }
            if (!isCustomOverrides) {
                setCustomPermissions(filterAllowedPerms(ARCHETYPE_DEFAULT_PERMISSIONS[nextArchetype] || []))
            }
            return { ...f, role: newRole, archetype: nextArchetype }
        })
    }

    const handleArchetypeChange = (newArchetype) => {
        setForm(f => ({ ...f, archetype: newArchetype }))
        if (!isCustomOverrides) {
            setCustomPermissions(filterAllowedPerms(ARCHETYPE_DEFAULT_PERMISSIONS[newArchetype] || []))
        }
    }

    const togglePermission = (key) => {
        const block = blockedMap[key]
        if (block) {
            if (block.code === 'PLAN_LOCKED' && block.featureKey) {
                triggerUpgradePrompt({ featureKey: block.featureKey, featureLabel: block.featureLabel })
            }
            return
        }
        setIsCustomOverrides(true)
        setCustomPermissions(prev => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }

    const toggleGroup = (perms) => {
        const allowedPerms = perms.filter(p => !blockedMap[p.key])
        if (allowedPerms.length === 0) {
            const firstBlocked = perms.find(p => blockedMap[p.key]?.code === 'PLAN_LOCKED')
            if (firstBlocked) {
                const b = blockedMap[firstBlocked.key]
                triggerUpgradePrompt({ featureKey: b.featureKey, featureLabel: b.featureLabel })
            }
            return
        }
        setIsCustomOverrides(true)
        setCustomPermissions(prev => {
            const next = new Set(prev)
            const allOn = allowedPerms.every(p => next.has(p.key))
            if (allOn) allowedPerms.forEach(p => next.delete(p.key))
            else allowedPerms.forEach(p => next.add(p.key))
            return next
        })
    }

    useEffect(() => {
        let mounted = true

        // 1. Fetch designations from app_settings
        api.get('/api/settings/map')
            .then(res => {
                if (!mounted) return
                const raw = res.data?.['company.designations']
                if (raw) {
                    try {
                        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            setDesignations(parsed)
                        }
                    } catch (e) {
                        console.warn('Failed to parse company.designations setting', e)
                    }
                }
            })
            .catch(() => {
                // Keep DEFAULT_DESIGNATIONS fallback
            })

        // 2. Fetch managers if not passed via props
        if (!propUsers || propUsers.length === 0) {
            api.get('/api/management/users')
                .then(res => {
                    if (!mounted) return
                    if (Array.isArray(res.data)) {
                        setManagers(res.data.filter(u => u.active !== false))
                    }
                })
                .catch(err => {
                    console.error('Failed to load active managers:', err)
                })
        } else {
            setManagers(propUsers.filter(u => u.active !== false))
        }

        if (!propPolicy) {
            api.get('/api/management/access-policy', { suppressErrorToast: true })
                .then(res => {
                    if (!mounted || !res?.data) return
                    setPolicy(res.data)
                    const bMap = res.data.blockedPermissions || {}
                    setCustomPermissions(prev => new Set([...prev].filter(k => !bMap[k])))
                })
                .catch(() => {})
        }

        return () => {
            mounted = false
        }
    }, [propUsers, propPolicy])

    const submit = async (e) => {
        e.preventDefault()
        if (policy?.seatLimitReached) {
            triggerUpgradePrompt({
                reason: 'quota',
                message: `Your ${policy.planName || 'current'} plan has reached its ${policy.maxUsers}-user limit. Upgrade your plan to add more seats.`,
            })
            return
        }
        setError('')
        setLoading(true)
        try {
            const selectedAllowed = [...customPermissions].filter(k => !blockedMap[k])
            const payload = {
                name: form.name.trim(),
                email: form.email.trim(),
                password: form.password,
                role: canInviteAdmin ? form.role : 'AGENT',
                archetype: form.archetype,
                designation: form.designation?.trim() || null,
                managerId: form.managerId ? Number(form.managerId) : null,
                permissions: isCustomOverrides ? selectedAllowed : null,
            }
            await onSubmit(payload)
            onClose()
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to create user'))
        } finally {
            setLoading(false)
        }
    }

    const arch = getArchetypeConfig(form.archetype, form.role)
    const permissionCount = getArchetypePermissionCount(form.archetype)

    return (
        <>
            <div
                className="fixed inset-0 z-40 backdrop-blur-sm"
                style={{ background: 'rgba(15,23,42,0.5)' }}
                onClick={onClose}
            />
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div
                    className="w-full max-w-md rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
                    style={{ background: T.surface, border: `1px solid ${T.border}` }}
                >
                    {/* Header */}
                    <div
                        className="px-6 py-5 flex items-center justify-between shrink-0"
                        style={{ borderBottom: `1px solid ${T.border}` }}
                    >
                        <div>
                            <h3 className="text-base font-bold" style={{ color: T.textPrimary }}>
                                Add New User
                            </h3>
                            <p className="text-xs sm:text-sm" style={{ color: T.textMuted }}>
                                They'll receive an account and join your org chart immediately
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg"
                            style={{ color: T.textMuted }}
                            onMouseEnter={e => { e.currentTarget.style.background = T.surfaceHigh }}
                            onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
                        >
                            <span className="material-symbols-outlined text-[20px]">close</span>
                        </button>
                    </div>

                    {/* Scrollable Form */}
                    <form onSubmit={submit} className="p-6 flex flex-col gap-4 overflow-y-auto">
                        {policy && (
                            <div
                                className="px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs"
                                style={{
                                    background: policy.seatLimitReached ? T.errorDim : T.primaryFaint,
                                    borderColor: policy.seatLimitReached ? `${T.error}40` : `${T.primary}30`,
                                    color: policy.seatLimitReached ? T.error : T.textPrimary,
                                }}
                            >
                                <div className="min-w-0">
                                    <p className="font-extrabold truncate">
                                        Access Policy: {policy.planName || 'Active Plan'}
                                    </p>
                                    <p className="text-[11px]" style={{ color: policy.seatLimitReached ? T.error : T.textSecondary }}>
                                        {policy.seatLimitReached
                                            ? `Seat quota full (${policy.usedUsers}/${policy.maxUsers} seats used).`
                                            : `${policy.remainingUsers} of ${policy.maxUsers} user seats remaining · Plan-gated capabilities applied`}
                                    </p>
                                </div>
                                {policy.seatLimitReached && (
                                    <button
                                        type="button"
                                        onClick={() => triggerUpgradePrompt({ reason: 'quota' })}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-black text-white shrink-0 cursor-pointer"
                                        style={{ background: T.primary }}
                                    >
                                        Upgrade
                                    </button>
                                )}
                            </div>
                        )}
                        {error && (
                            <div
                                className="px-4 py-3 rounded-xl text-sm font-medium"
                                style={{ background: T.errorDim, color: T.error }}
                            >
                                {error}
                            </div>
                        )}

                        {/* Full Name */}
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                Full Name *
                            </label>
                            <input
                                className="crm-input"
                                placeholder="Jane Doe"
                                value={form.name}
                                onChange={e => set('name', e.target.value)}
                                required
                            />
                        </div>

                        {/* Email */}
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                Email *
                            </label>
                            <input
                                className="crm-input"
                                type="email"
                                placeholder="jane@company.com"
                                value={form.email}
                                onChange={e => set('email', e.target.value)}
                                required
                            />
                        </div>

                        {/* Password */}
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                Password *
                            </label>
                            <input
                                className="crm-input"
                                type="password"
                                placeholder="Min 6 characters"
                                value={form.password}
                                onChange={e => set('password', e.target.value)}
                                required
                                minLength={6}
                            />
                        </div>

                        {/* Role selection if allowed */}
                        {canInviteAdmin && (
                            <div className="flex flex-col gap-1.5">
                                <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                    System Role *
                                </label>
                                <CustomSelect
                                    className="crm-select"
                                    value={form.role}
                                    onChange={e => handleRoleChange(e.target.value)}
                                >
                                    <option value="AGENT">Agent</option>
                                    <option value="ADMIN">Admin</option>
                                </CustomSelect>
                            </div>
                        )}

                        {/* Role Archetype & Scope */}
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                Role Archetype & Scope *
                            </label>
                            <CustomSelect
                                className="crm-select"
                                value={form.archetype}
                                onChange={e => handleArchetypeChange(e.target.value)}
                            >
                                {ARCHETYPE_OPTIONS.map(opt => (
                                    <option
                                        key={opt.value}
                                        value={opt.value}
                                        disabled={form.role === 'AGENT' && opt.value === 'EXECUTIVE'}
                                    >
                                        {opt.emoji} {opt.label} ({opt.scopeLabel})
                                        {form.role === 'AGENT' && opt.value === 'EXECUTIVE' ? ' — Admins Only' : ''}
                                    </option>
                                ))}
                            </CustomSelect>
                            {form.role === 'AGENT' && (
                                <span className="text-[11px]" style={{ color: T.textMuted }}>
                                    Agents cannot hold Executive archetype (Executive requires Admin role)
                                </span>
                            )}
                        </div>

                        {/* Archetype Live Preview Card */}
                        <div
                            className="p-3.5 rounded-xl flex flex-col gap-2 transition-all duration-200"
                            style={{
                                background: arch.bg,
                                border: `1px solid ${arch.border}`,
                            }}
                        >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold"
                                    style={{
                                        background: 'rgba(255, 255, 255, 0.75)',
                                        color: arch.color,
                                        border: `1px solid ${arch.border}`,
                                    }}
                                >
                                    <span>{arch.emoji}</span>
                                    <span>{arch.label}</span>
                                </span>

                                {/* Permission count chip */}
                                <span
                                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md"
                                    style={{
                                        background: 'rgba(0, 0, 0, 0.05)',
                                        color: T.textPrimary,
                                    }}
                                >
                                    <span>🛡️</span>
                                    <span>{permissionCount}/{TOTAL_SYSTEM_PERMISSIONS} Permissions Auto-Assigned</span>
                                </span>
                            </div>

                            <div className="text-xs" style={{ color: T.textSecondary }}>
                                <span className="font-semibold" style={{ color: arch.color }}>
                                    {arch.scopeLabel}
                                </span>
                                <span> — {arch.description}</span>
                            </div>
                        </div>

                        {/* Collapsed Accordion for Custom Permissions */}
                        <div
                            className="rounded-xl overflow-hidden border transition-all"
                            style={{ borderColor: T.borderSubtle, background: T.surfaceRaised }}
                        >
                            <button
                                type="button"
                                onClick={() => setShowPermissionsAccordion(prev => !prev)}
                                className="w-full px-4 py-2.5 text-xs font-bold flex items-center justify-between text-left transition-colors cursor-pointer"
                                style={{ color: T.textPrimary }}
                            >
                                <span className="flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-[16px]" style={{ color: T.primary }}>tune</span>
                                    <span>Customize Permissions (Optional)</span>
                                    {isCustomOverrides && (
                                        <span
                                            className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                                            style={{ background: T.warningDim, color: T.warning }}
                                        >
                                            Customized
                                        </span>
                                    )}
                                </span>
                                <span className="material-symbols-outlined text-[18px]" style={{ color: T.textMuted }}>
                                    {showPermissionsAccordion ? 'expand_less' : 'expand_more'}
                                </span>
                            </button>

                            {showPermissionsAccordion && (
                                <div
                                    className="p-3.5 flex flex-col gap-3 max-h-56 overflow-y-auto"
                                    style={{ borderTop: `1px solid ${T.borderSubtle}`, background: T.surface }}
                                >
                                    <p className="text-[11px]" style={{ color: T.textMuted }}>
                                        Permissions are pre-selected based on the <strong>{arch.label}</strong> template. Check or uncheck permissions to customize access for this user.
                                    </p>
                                    {PERMISSION_GROUPS.map(group => {
                                        const groupAllActive = group.perms.every(p => customPermissions.has(p.key))
                                        return (
                                            <div key={group.label} className="flex flex-col gap-1.5">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: T.textMuted }}>
                                                        <span className="material-symbols-outlined text-[14px]">{group.icon}</span>
                                                        {group.label}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleGroup(group.perms)}
                                                        className="text-[10px] font-semibold hover:underline"
                                                        style={{ color: T.primary }}
                                                    >
                                                        {groupAllActive ? 'Deselect all' : 'Select all'}
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                    {group.perms.map(p => {
                                                        const block = blockedMap[p.key]
                                                        const checked = !block && customPermissions.has(p.key)
                                                        return (
                                                            <label
                                                                key={p.key}
                                                                onClick={block ? (e) => { e.preventDefault(); togglePermission(p.key) } : undefined}
                                                                title={block ? block.reason : p.label}
                                                                className="flex items-center justify-between gap-2 p-1.5 rounded-lg cursor-pointer text-xs transition-colors hover:bg-black/5"
                                                                style={{
                                                                    color: block ? T.textMuted : (checked ? T.textPrimary : T.textMuted),
                                                                    opacity: block ? 0.65 : 1,
                                                                }}
                                                            >
                                                                <span className="flex items-center gap-2 min-w-0">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        disabled={Boolean(block)}
                                                                        onChange={() => togglePermission(p.key)}
                                                                        className="rounded text-primary focus:ring-0"
                                                                    />
                                                                    <span className="truncate">{p.label}</span>
                                                                </span>
                                                                {block && (
                                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0" style={{ background: T.warningDim, color: T.warning }}>
                                                                        <span className="material-symbols-outlined text-[10px]">lock</span>
                                                                        {block.code === 'PLAN_LOCKED' ? 'PRO' : 'LOCK'}
                                                                    </span>
                                                                )}
                                                            </label>
                                                        )
                                                    })}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Designation Combobox / Suggestions */}
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                    Designation / Title
                                </label>
                                <span className="text-[10px]" style={{ color: T.textMuted }}>
                                    Preset or custom
                                </span>
                            </div>
                            <input
                                list="invite-designations-list"
                                className="crm-input"
                                placeholder="e.g. Sales Director, Account Executive..."
                                value={form.designation}
                                onChange={e => set('designation', e.target.value)}
                                maxLength={100}
                            />
                            <datalist id="invite-designations-list">
                                {designations.map(d => (
                                    <option key={d} value={d} />
                                ))}
                            </datalist>

                            {/* Popular Suggestions Quick Pills */}
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                {designations.slice(0, 4).map(d => (
                                    <button
                                        key={d}
                                        type="button"
                                        onClick={() => set('designation', d)}
                                        className="text-[10px] px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer"
                                        style={{
                                            background: form.designation === d ? T.primaryDim : T.surfaceRaised,
                                            color: form.designation === d ? T.primary : T.textSecondary,
                                            border: `1px solid ${form.designation === d ? T.primary + '50' : T.borderSubtle}`,
                                        }}
                                    >
                                        {d}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Reports To (Manager) Select */}
                        <div className="flex flex-col gap-1.5">
                            <label className="text-[12px] font-bold uppercase tracking-wide" style={{ color: T.textMuted }}>
                                Reports To (Manager)
                            </label>
                            <CustomSelect
                                className="crm-select"
                                value={form.managerId}
                                onChange={e => set('managerId', e.target.value)}
                                placeholder="None (Top-Level / Root Leader)"
                            >
                                <option value="">— None (Top-Level / Root Leader) —</option>
                                {managers.map(u => (
                                    <option key={u.id} value={u.id}>
                                        {u.name} {u.designation ? `(${u.designation} · ${u.role})` : `(${u.role})`}
                                    </option>
                                ))}
                            </CustomSelect>
                            <span className="text-[11px]" style={{ color: T.textMuted }}>
                                {form.role === 'ADMIN' && !form.managerId
                                    ? 'Admins without an explicit manager will default to reporting to the Company Super Admin'
                                    : 'Defines the supervisor and branch location on the Org Chart'}
                            </span>
                        </div>

                        {/* Actions */}
                        <div className="flex gap-3 pt-3 mt-1" style={{ borderTop: `1px solid ${T.borderSubtle}` }}>
                            <button type="button" onClick={onClose} className="crm-btn-ghost flex-1">
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={loading}
                                className="crm-btn-primary flex-1 flex items-center justify-center gap-2"
                            >
                                {loading ? (
                                    <div
                                        className="w-4 h-4 rounded-full border-2 animate-spin"
                                        style={{ borderColor: 'white', borderTopColor: 'transparent' }}
                                    />
                                ) : (
                                    <span className="material-symbols-outlined text-[16px]">person_add</span>
                                )}
                                {loading ? 'Creating...' : 'Create User'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </>
    )
}
