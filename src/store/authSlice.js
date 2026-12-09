import { createSlice } from '@reduxjs/toolkit'
import { clearAllCaches } from '../utils/cacheUtils'
import { API_BASE_URL } from '../constants/config'

const readSession = () => ({
    token: localStorage.getItem('token') || '',
    name: localStorage.getItem('name') || 'User',
    role: localStorage.getItem('role') || 'AGENT',
    userId: localStorage.getItem('userId') || '',
    email: localStorage.getItem('email') || '',
    permissions: JSON.parse(localStorage.getItem('permissions') || '[]'),
    companyId: localStorage.getItem('companyId') || '',
    companyName: localStorage.getItem('companyName') || '',
    companyStatus: localStorage.getItem('companyStatus') || '',
    trialEndsAt: localStorage.getItem('trialEndsAt') || '',
    entitlements: null,
})

const persistSession = (session) => {
    Object.entries(session).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') {
            localStorage.removeItem(key)
        } else {
            localStorage.setItem(key, typeof value === 'object' ? JSON.stringify(value) : value)
        }
    })
}

const authSlice = createSlice({
    name: 'auth',
    initialState: readSession(),
    reducers: {
        setCredentials: (state, action) => {
            const session = {
                token: action.payload.token || '',
                name: action.payload.name || 'User',
                role: action.payload.role || 'AGENT',
                userId: action.payload.id || action.payload.userId || '',
                email: action.payload.email || '',
                permissions: action.payload.permissions || [],
                // ✅ persist company info
                companyId: action.payload.companyId ? String(action.payload.companyId) : '',
                companyName: action.payload.companyName || '',
                companyStatus: action.payload.companyStatus || '',
                trialEndsAt: action.payload.trialEndsAt || '',
            }
            persistSession(session)
            Object.assign(state, session)
        },
        setPermissions: (state, action) => {
            state.permissions = action.payload
            localStorage.setItem('permissions', JSON.stringify(action.payload))
        },
        setEntitlements: (state, action) => {
            state.entitlements = action.payload || null
        },
        updateCompanyStatus: (state, action) => {
            state.companyStatus = action.payload.companyStatus || ''
            state.trialEndsAt = action.payload.trialEndsAt || ''
            if (action.payload.companyStatus) {
                localStorage.setItem('companyStatus', action.payload.companyStatus)
            } else {
                localStorage.removeItem('companyStatus')
            }
            if (action.payload.trialEndsAt) {
                localStorage.setItem('trialEndsAt', action.payload.trialEndsAt)
            } else {
                localStorage.removeItem('trialEndsAt')
            }
        },
        updateProfileSession: (state, action) => {
            const updates = {
                name: action.payload.name ?? state.name,
                email: action.payload.email ?? state.email,
                role: action.payload.role ?? state.role,
                userId: action.payload.id ?? action.payload.userId ?? state.userId,
                token: state.token,
                permissions: state.permissions,
                companyId: state.companyId,
                companyName: state.companyName,
                companyStatus: state.companyStatus,
                trialEndsAt: state.trialEndsAt,
            }
            persistSession(updates)
            Object.assign(state, updates)
        },
        signOut: (state) => {
            clearAllCaches()
            localStorage.clear()
            Object.assign(state, {
                token: '', name: 'User', role: 'AGENT',
                userId: '', email: '', permissions: [],
                companyId: '', companyName: '',
                companyStatus: '', trialEndsAt: '',
                entitlements: null,
            })
        },
    },
})

export const { setCredentials, setPermissions, setEntitlements, updateProfileSession, updateCompanyStatus, signOut } = authSlice.actions

export const logoutAndSignOut = () => (dispatch, getState) => {
    const token = getState()?.auth?.token || localStorage.getItem('token')
    if (token) {
        const base = (API_BASE_URL || '').replace(/\/$/, '')
        try {
            fetch(`${base}/api/auth/logout`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                keepalive: true,
            }).catch(() => {})
        } catch {
            // Best-effort server-side session revocation
        }
    }
    dispatch(signOut())
}

export default authSlice.reducer