import { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { T } from '../../constants/theme'
import SettingsSection from './SettingsSection'
import UserTable from './UserTable'
import InviteUserModal from './InviteUserModal'
import api from '../../api'
import ConfirmModal from '../ui/ConfirmModal'
import usePermission from '../../hooks/usePermission'
import { triggerUpgradePrompt } from '../../utils/licensing'

export default function AgentManagementSettings() {
    const role = useSelector(state => state.auth.role)
    const currentUserId = Number(useSelector(state => state.auth.userId))

    const [users, setUsers] = useState([])
    const [accessPolicy, setAccessPolicy] = useState(null)
    const [loading, setLoading] = useState(true)
    const [showInvite, setShowInvite] = useState(false)
    const [deleteConfirmId, setDeleteConfirmId] = useState(null)

    // Agent specific permissions
    const isCompanySuperAdmin = role === 'COMPANY_SUPER_ADMIN' || role === 'SUPER_ADMIN'
    const canViewUsers = usePermission('USERS_VIEW') || role === 'ADMIN' || isCompanySuperAdmin
    const canCreateUsers = usePermission('USERS_CREATE') || role === 'ADMIN' || isCompanySuperAdmin
    const canDeleteUsers = usePermission('USERS_DELETE') || role === 'ADMIN' || isCompanySuperAdmin

    const loadUsers = async () => {
        setLoading(true)
        try {
            const [usersRes, policyRes] = await Promise.all([
                api.get('/api/management/users'),
                api.get('/api/management/access-policy', { suppressErrorToast: true }).catch(() => ({ data: null })),
            ])
            setUsers(usersRes.data)
            if (policyRes?.data) setAccessPolicy(policyRes.data)
        } catch (err) {
            console.error('Failed to load users', err)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        if (canViewUsers) {
            loadUsers()
        } else {
            setLoading(false)
        }
    }, [canViewUsers])

    const createUser = async (form) => {
        const userRole = isCompanySuperAdmin ? (form.role || 'AGENT') : 'AGENT'
        const res = await api.post('/api/management/users', { ...form, role: userRole })
        loadUsers()
        return res.data
    }

    const handlePromote = async (userId) => {
        try {
            await api.put(`/api/management/users/${userId}/promote-admin`)
            loadUsers()
        } catch (err) {
            console.error('Failed to promote user to Admin', err)
        }
    }

    const handleDemote = async (userId) => {
        try {
            await api.put(`/api/management/users/${userId}/demote-agent`)
            loadUsers()
        } catch (err) {
            console.error('Failed to demote Admin to Agent', err)
        }
    }

    const confirmDelete = async () => {
        if (!deleteConfirmId) return
        try {
            await api.delete(`/api/management/users/${deleteConfirmId}`)
            loadUsers()
        } catch (err) {
            console.error(err)
        } finally {
            setDeleteConfirmId(null)
        }
    }

    if (!canViewUsers) {
        return (
            <div className="p-8 text-center" style={{ color: T.textMuted }}>
                You do not have permission to view team management.
            </div>
        )
    }

    const displayedUsers = isCompanySuperAdmin
        ? users.filter(u => u.role !== 'SUPER_ADMIN')
        : users.filter(u => u.role === 'AGENT')

    return (
        <div className="flex flex-col gap-6">
            <SettingsSection title="Team Management" description="Create and manage team members on your team" noPad>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4"
                    style={{ borderBottom: `1px solid ${T.border}` }}>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <p className="text-sm font-semibold" style={{ color: T.textPrimary }}>
                            {displayedUsers.length} team member{displayedUsers.length !== 1 ? 's' : ''}
                        </p>
                        {accessPolicy?.maxUsers > 0 && (
                            <span
                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
                                style={{
                                    background: accessPolicy.seatLimitReached ? T.errorDim : T.primaryFaint,
                                    color: accessPolicy.seatLimitReached ? T.error : T.primary,
                                    borderColor: accessPolicy.seatLimitReached ? `${T.error}35` : `${T.primary}30`,
                                }}
                            >
                                <span className="material-symbols-outlined text-[13px]">badge</span>
                                Seats: {accessPolicy.usedUsers ?? displayedUsers.length} / {accessPolicy.maxUsers} ({accessPolicy.planName || 'Plan'})
                            </span>
                        )}
                    </div>
                    {canCreateUsers && (
                        <button onClick={() => {
                            if (accessPolicy?.seatLimitReached) {
                                triggerUpgradePrompt({
                                    reason: 'quota',
                                    message: `Your ${accessPolicy.planName || 'current'} plan has reached its ${accessPolicy.maxUsers}-seat user limit (${accessPolicy.usedUsers}/${accessPolicy.maxUsers} used). Upgrade your subscription to add more team members.`,
                                })
                                return
                            }
                            setShowInvite(true)
                        }}
                            className="crm-btn-primary w-full sm:w-auto justify-center flex items-center gap-2 text-sm">
                            <span className="material-symbols-outlined text-[16px]">{accessPolicy?.seatLimitReached ? 'lock' : 'person_add'}</span>
                            Add Team Member
                        </button>
                    )}
                </div>
                <UserTable
                    users={displayedUsers}
                    allUsers={users}
                    loading={loading}
                    currentUserId={currentUserId}
                    canPromote={isCompanySuperAdmin}
                    canDemote={isCompanySuperAdmin}
                    canDelete={canDeleteUsers}
                    onPromote={handlePromote}
                    onDemote={handleDemote}
                    onDelete={(id) => setDeleteConfirmId(id)}
                    onUserUpdated={loadUsers}
                />
            </SettingsSection>

            {showInvite && (
                <InviteUserModal
                    onClose={() => setShowInvite(false)}
                    onSubmit={createUser}
                    allowAdminRole={isCompanySuperAdmin}
                    users={users}
                    accessPolicy={accessPolicy}
                />
            )}

            <ConfirmModal
                isOpen={!!deleteConfirmId}
                title="Delete User"
                message="Are you sure you want to delete this user? This cannot be undone."
                confirmText="Delete User"
                onConfirm={confirmDelete}
                onCancel={() => setDeleteConfirmId(null)}
            />
        </div>
    )
}
