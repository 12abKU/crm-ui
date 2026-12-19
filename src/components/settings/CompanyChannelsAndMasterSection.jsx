import { useState, useEffect } from 'react'
import { useSelector } from 'react-redux'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'react-hot-toast'
import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { T } from '../../constants/theme'
import { companyIntegrationsAPI } from '../../api/integrations'
import api, { extractApiErrorMessage } from '../../api'
import { useDialog } from '../../contexts/DialogContext'
import AppIcon from '../ui/AppIcon'

const CRM_MAP_FIELDS = [
    { key: 'fullName', label: 'Lead Full Name', placeholder: 'e.g. customer.name or full_name' },
    { key: 'email', label: 'Email Address', placeholder: 'e.g. contact.email or work_email' },
    { key: 'phone', label: 'Phone / Mobile', placeholder: 'e.g. contact.mobile or phoneNumber' },
    { key: 'company', label: 'Company / Account Name', placeholder: 'e.g. org.companyName' },
    { key: 'title', label: 'Lead Title / Product', placeholder: 'e.g. inquiry.subject or product' },
    { key: 'city', label: 'City / Location', placeholder: 'e.g. address.city' },
    { key: 'message', label: 'Requirement / Notes', placeholder: 'e.g. inquiry.notes or comments' },
    { key: 'source', label: 'Custom Source Tag', placeholder: 'e.g. utm_source or channel' },
    { key: 'externalId', label: 'External Dedupe ID', placeholder: 'e.g. lead_id or ref_id' },
]

export default function CompanyChannelsAndMasterSection({ integrations, onUpdated, mode = 'all', inboundWebhookUrl }) {
    const { confirm } = useDialog()
    const role = useSelector((s) => s.auth?.role)
    const isCompanyAdmin = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN'

    const [searchParams] = useSearchParams()
    const targetSection = searchParams.get('section')

    useEffect(() => {
        if (!targetSection) return
        const el = document.getElementById(`channel-${targetSection}`)
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
    }, [targetSection])

    const [google, setGoogle] = useState({
        clientId: integrations?.googleClientId || '',
        clientSecret: '',
        redirectUri: integrations?.googleRedirectUri || `${window.location.origin}/api/gmail/callback`,
        gmailSharedEnabled: integrations?.gmailSharedEnabled ?? true,
        gmailAllowMemberConnect: integrations?.gmailAllowMemberConnect ?? true,
    })
    const [savingGoogle, setSavingGoogle] = useState(false)
    const [connectingGmail, setConnectingGmail] = useState(false)
    const [showGoogleSecret, setShowGoogleSecret] = useState(false)

    const [whatsapp, setWhatsapp] = useState({
        phoneNumberId: integrations?.whatsappPhoneNumberId || '',
        businessAccountId: integrations?.whatsappBusinessAccountId || '',
        accessToken: '',
        verifyToken: integrations?.whatsappVerifyToken || '',
    })
    const [savingWhatsapp, setSavingWhatsapp] = useState(false)
    const [showWhatsappSecret, setShowWhatsappSecret] = useState(false)
    const [revealingChannel, setRevealingChannel] = useState(null)

    const [notify, setNotify] = useState({
        emailEnabled: Boolean(integrations?.leadNotifyEmailEnabled),
        whatsappEnabled: Boolean(integrations?.leadNotifyWhatsappEnabled),
        notifyEmails: integrations?.leadNotifyEmails || '',
        notifyWhatsappNumbers: integrations?.leadNotifyWhatsappNumbers || '',
        whatsappTemplate: integrations?.leadNotifyWhatsappTemplate || '',
    })
    const [savingNotify, setSavingNotify] = useState(false)

    const [mapping, setMapping] = useState(() => ({ ...(integrations?.leadFieldMapping || {}) }))
    const [savingMapper, setSavingMapper] = useState(false)

    const showChannels = mode === 'all' || mode === 'channels'
    const showMapper = mode === 'all' || mode === 'mapper'

    const copyText = async (txt, label) => {
        if (!txt) return
        try {
            await navigator.clipboard.writeText(txt)
            toast.success(`${label} copied`)
        } catch {
            toast.error('Copy failed')
        }
    }

    const toggleSecretVisibility = async (channel) => {
        const isGoogle = channel === 'google'
        const isShown = isGoogle ? showGoogleSecret : showWhatsappSecret
        const setShown = isGoogle ? setShowGoogleSecret : setShowWhatsappSecret
        const currentValue = isGoogle ? google.clientSecret : whatsapp.accessToken
        const isConfigured = isGoogle ? integrations?.googleConfigured : integrations?.whatsappConfigured

        if (isShown) {
            setShown(false)
            return
        }
        if (currentValue) {
            setShown(true)
            return
        }
        if (!isConfigured || !isCompanyAdmin) {
            setShown(true)
            return
        }
        setRevealingChannel(channel)
        try {
            const res = await companyIntegrationsAPI.revealSecret(channel)
            const secret = res.data?.secret || ''
            if (isGoogle) {
                setGoogle((p) => ({ ...p, clientSecret: secret }))
            } else {
                setWhatsapp((p) => ({ ...p, accessToken: secret }))
            }
            setShown(true)
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to reveal saved secret'))
        } finally {
            setRevealingChannel(null)
        }
    }

    const saveGoogle = async () => {
        setSavingGoogle(true)
        try {
            const res = await companyIntegrationsAPI.updateGoogle(google)
            onUpdated?.(res.data)
            setGoogle((p) => ({ ...p, clientSecret: '' }))
            setShowGoogleSecret(false)
            toast.success('Company Gmail / Google OAuth keys saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save Google keys'))
        } finally {
            setSavingGoogle(false)
        }
    }

    const clearGoogle = async () => {
        const ok = await confirm({
            title: 'Clear Google / Gmail OAuth Keys?',
            message: 'Clearing these credentials will disable Gmail sending and disconnect centralized Gmail for your team until reconfigured.',
            confirmText: 'Clear Keys',
        })
        if (!ok) return
        setSavingGoogle(true)
        try {
            const res = await companyIntegrationsAPI.clearGoogle()
            onUpdated?.(res.data)
            setGoogle({
                clientId: '',
                clientSecret: '',
                redirectUri: `${window.location.origin}/api/gmail/callback`,
                gmailSharedEnabled: res.data?.gmailSharedEnabled ?? true,
                gmailAllowMemberConnect: res.data?.gmailAllowMemberConnect ?? true,
            })
            setShowGoogleSecret(false)
            toast.success('Company Google keys cleared')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to clear Google keys'))
        } finally {
            setSavingGoogle(false)
        }
    }

    const connectCentralizedGmail = async () => {
        setConnectingGmail(true)
        try {
            const res = await api.get('/api/gmail/auth-url')
            if (res.data?.url) window.location.href = res.data.url
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Save Gmail OAuth keys first'))
            setConnectingGmail(false)
        }
    }

    const saveWhatsapp = async () => {
        setSavingWhatsapp(true)
        try {
            const res = await companyIntegrationsAPI.updateWhatsapp(whatsapp)
            onUpdated?.(res.data)
            setWhatsapp((p) => ({ ...p, accessToken: '' }))
            setShowWhatsappSecret(false)
            toast.success('Company WhatsApp Cloud API keys saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save WhatsApp keys'))
        } finally {
            setSavingWhatsapp(false)
        }
    }

    const clearWhatsapp = async () => {
        const ok = await confirm({
            title: 'Clear WhatsApp Cloud API Keys?',
            message: 'Clearing these credentials will stop WhatsApp messaging and webhook delivery for your company until reconfigured.',
            confirmText: 'Clear Keys',
        })
        if (!ok) return
        setSavingWhatsapp(true)
        try {
            const res = await companyIntegrationsAPI.clearWhatsapp()
            onUpdated?.(res.data)
            setWhatsapp({ phoneNumberId: '', businessAccountId: '', accessToken: '', verifyToken: '' })
            setShowWhatsappSecret(false)
            toast.success('Company WhatsApp keys cleared')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to clear WhatsApp keys'))
        } finally {
            setSavingWhatsapp(false)
        }
    }

    const saveNotifications = async () => {
        setSavingNotify(true)
        try {
            const res = await companyIntegrationsAPI.updateLeadNotifications(notify)
            onUpdated?.(res.data)
            toast.success('Lead arrival notification settings saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save notification settings'))
        } finally {
            setSavingNotify(false)
        }
    }

    const saveMapper = async () => {
        setSavingMapper(true)
        try {
            const res = await companyIntegrationsAPI.updateLeadMapper(mapping)
            onUpdated?.(res.data)
            toast.success('Custom lead field mapping saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save field mapping'))
        } finally {
            setSavingMapper(false)
        }
    }

    return (
        <div className="space-y-6">
            {showChannels && (
                <>
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                        {/* Google / Gmail */}
                        <div
                            id="channel-gmail"
                            className="rounded-2xl border p-5 space-y-4 transition-all"
                            style={{
                                background: T.surface,
                                borderColor: targetSection === 'gmail' ? T.primary : T.border,
                                boxShadow: targetSection === 'gmail' ? `0 0 0 1px ${T.primary}` : undefined,
                            }}
                        >
                            <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                                <div>
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                        Company Email (Google / Gmail OAuth)
                                    </h3>
                                    <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                        {integrations?.googleConfigured ? 'Configured for team Gmail sync' : 'Connect your Google Cloud OAuth app'}
                                    </p>
                                </div>
                                <span
                                    className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                                    style={{
                                        background: integrations?.googleConfigured ? 'rgba(16,185,129,0.14)' : T.surfaceHigh,
                                        color: integrations?.googleConfigured ? '#10B981' : T.textMuted,
                                    }}
                                >
                                    {integrations?.googleConfigured ? 'Active' : 'Setup Required'}
                                </span>
                            </div>

                            <div className="space-y-3">
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Google Client ID</label>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={google.clientId}
                                        onChange={(e) => setGoogle((p) => ({ ...p, clientId: e.target.value }))}
                                        placeholder="Google OAuth Client ID"
                                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Client Secret</label>
                                        {integrations?.googleConfigured && (
                                            <span className="text-[10px] font-semibold" style={{ color: '#10B981' }}>
                                                Saved on server (encrypted)
                                            </span>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <input
                                            type={showGoogleSecret ? 'text' : 'password'}
                                            disabled={!isCompanyAdmin}
                                            value={google.clientSecret}
                                            onChange={(e) => setGoogle((p) => ({ ...p, clientSecret: e.target.value }))}
                                            placeholder={integrations?.googleConfigured ? 'Saved — click eye to reveal or type new secret' : 'Google Client Secret'}
                                            className="w-full px-3 py-2 pr-10 rounded-xl border text-xs font-mono outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                        {isCompanyAdmin && (
                                            <button
                                                type="button"
                                                onClick={() => toggleSecretVisibility('google')}
                                                disabled={revealingChannel === 'google'}
                                                title={showGoogleSecret ? 'Hide Client Secret' : 'Show Client Secret'}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg cursor-pointer opacity-75 hover:opacity-100 disabled:opacity-40"
                                                style={{ color: T.textSecondary }}
                                            >
                                                {showGoogleSecret ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>OAuth Redirect URI</label>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={google.redirectUri}
                                        onChange={(e) => setGoogle((p) => ({ ...p, redirectUri: e.target.value }))}
                                        placeholder="https://crm.iinventive.com/api/gmail/callback"
                                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div className="p-3 rounded-xl border space-y-2.5" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                                    <label className="flex items-start justify-between gap-3 cursor-pointer">
                                        <div>
                                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>
                                                Centralized Company Gmail Mode
                                            </span>
                                            <span className="text-[11px] block mt-0.5" style={{ color: T.textMuted }}>
                                                All team members can send & view emails using the company&apos;s connected Gmail account.
                                            </span>
                                        </div>
                                        <input
                                            type="checkbox"
                                            disabled={!isCompanyAdmin}
                                            checked={google.gmailSharedEnabled}
                                            onChange={(e) => setGoogle((p) => ({ ...p, gmailSharedEnabled: e.target.checked }))}
                                            className="w-4 h-4 mt-0.5 accent-indigo-600 shrink-0"
                                        />
                                    </label>
                                    <label className="flex items-start justify-between gap-3 pt-2 border-t cursor-pointer" style={{ borderColor: T.borderSubtle }}>
                                        <div>
                                            <span className="text-xs font-bold block" style={{ color: T.textPrimary }}>
                                                Allow Team Members to Connect Their Own Gmail
                                            </span>
                                            <span className="text-[11px] block mt-0.5" style={{ color: T.textMuted }}>
                                                Turn OFF to restrict agents strictly to the centralized company Gmail.
                                            </span>
                                        </div>
                                        <input
                                            type="checkbox"
                                            disabled={!isCompanyAdmin}
                                            checked={google.gmailAllowMemberConnect}
                                            onChange={(e) => setGoogle((p) => ({ ...p, gmailAllowMemberConnect: e.target.checked }))}
                                            className="w-4 h-4 mt-0.5 accent-indigo-600 shrink-0"
                                        />
                                    </label>
                                    {integrations?.sharedGmailEmail && (
                                        <div className="pt-2 border-t text-[11px] flex items-center justify-between gap-2" style={{ borderColor: T.borderSubtle, color: T.textSecondary }}>
                                            <span>Centralized Gmail: <strong className="text-emerald-500">{integrations.sharedGmailEmail}</strong></span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {isCompanyAdmin && (
                                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                    {integrations?.googleConfigured && (
                                        <button
                                            type="button"
                                            onClick={connectCentralizedGmail}
                                            disabled={connectingGmail}
                                            className="px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer"
                                            style={{ borderColor: T.border, color: T.primaryText, background: T.surfaceRaised }}
                                        >
                                            {connectingGmail ? 'Redirecting...' : integrations?.sharedGmailEmail ? 'Reconnect Gmail' : 'Connect Gmail Account'}
                                        </button>
                                    )}
                                    {integrations?.googleConfigured && (
                                        <button
                                            type="button"
                                            onClick={clearGoogle}
                                            disabled={savingGoogle}
                                            className="px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer"
                                            style={{ borderColor: T.border, color: '#EF4444' }}
                                        >
                                            Clear
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={saveGoogle}
                                        disabled={savingGoogle}
                                        className="crm-btn-primary text-xs px-4 py-2"
                                    >
                                        {savingGoogle ? 'Saving...' : 'Save Gmail Keys'}
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* WhatsApp Business Cloud API */}
                        <div
                            id="channel-whatsapp"
                            className="rounded-2xl border p-5 space-y-4 transition-all"
                            style={{
                                background: T.surface,
                                borderColor: targetSection === 'whatsapp' ? T.primary : T.border,
                                boxShadow: targetSection === 'whatsapp' ? `0 0 0 1px ${T.primary}` : undefined,
                            }}
                        >
                            <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: T.borderSubtle }}>
                                <div>
                                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                        WhatsApp Business Cloud API
                                    </h3>
                                    <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                        {integrations?.whatsappConfigured ? 'Configured for team WhatsApp messaging' : 'Connect Meta WhatsApp Cloud API credentials'}
                                    </p>
                                </div>
                                <span
                                    className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                                    style={{
                                        background: integrations?.whatsappConfigured ? 'rgba(16,185,129,0.14)' : T.surfaceHigh,
                                        color: integrations?.whatsappConfigured ? '#10B981' : T.textMuted,
                                    }}
                                >
                                    {integrations?.whatsappConfigured ? 'Active' : 'Setup Required'}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Phone Number ID</label>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={whatsapp.phoneNumberId}
                                        onChange={(e) => setWhatsapp((p) => ({ ...p, phoneNumberId: e.target.value }))}
                                        placeholder="Phone Number ID"
                                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Business Account ID</label>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={whatsapp.businessAccountId}
                                        onChange={(e) => setWhatsapp((p) => ({ ...p, businessAccountId: e.target.value }))}
                                        placeholder="Business Account ID"
                                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>System User Access Token</label>
                                        {integrations?.whatsappConfigured && (
                                            <span className="text-[10px] font-semibold" style={{ color: '#10B981' }}>
                                                Saved on server (encrypted)
                                            </span>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <input
                                            type={showWhatsappSecret ? 'text' : 'password'}
                                            disabled={!isCompanyAdmin}
                                            value={whatsapp.accessToken}
                                            onChange={(e) => setWhatsapp((p) => ({ ...p, accessToken: e.target.value }))}
                                            placeholder={integrations?.whatsappConfigured ? 'Saved — click eye to reveal or type new token' : 'System User Access Token'}
                                            className="w-full px-3 py-2 pr-10 rounded-xl border text-xs font-mono outline-none"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                        {isCompanyAdmin && (
                                            <button
                                                type="button"
                                                onClick={() => toggleSecretVisibility('whatsapp')}
                                                disabled={revealingChannel === 'whatsapp'}
                                                title={showWhatsappSecret ? 'Hide Access Token' : 'Show Access Token'}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg cursor-pointer opacity-75 hover:opacity-100 disabled:opacity-40"
                                                style={{ color: T.textSecondary }}
                                            >
                                                {showWhatsappSecret ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Webhook Verify Token</label>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={whatsapp.verifyToken}
                                        onChange={(e) => setWhatsapp((p) => ({ ...p, verifyToken: e.target.value }))}
                                        placeholder="Webhook Verify Token"
                                        className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                            </div>

                            {isCompanyAdmin && (
                                <div className="flex items-center justify-end gap-2 pt-1">
                                    {integrations?.whatsappConfigured && (
                                        <button
                                            type="button"
                                            onClick={clearWhatsapp}
                                            disabled={savingWhatsapp}
                                            className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                                            style={{ borderColor: T.border, color: '#EF4444' }}
                                        >
                                            Clear
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={saveWhatsapp}
                                        disabled={savingWhatsapp}
                                        className="crm-btn-primary text-xs px-4 py-2"
                                    >
                                        {savingWhatsapp ? 'Saving...' : 'Save WhatsApp Keys'}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Lead Arrival Notifications */}
                    <div className="rounded-2xl border p-5 space-y-4" style={{ background: T.surface, borderColor: T.border }}>
                        <div>
                            <h3 className="text-sm font-black flex items-center gap-2" style={{ color: T.textPrimary }}>
                                <AppIcon name="notifications" className="text-[18px]" style={{ color: T.primary }} />
                                Instant New-Lead Alerts (All Sources)
                            </h3>
                            <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                Notify your sales team via Email or WhatsApp whenever a new lead enters from Website, IndiaMART, Sulekha, or Meta.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl border space-y-2.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="text-xs font-bold" style={{ color: T.textPrimary }}>Send Email Alert</span>
                                    <input
                                        type="checkbox"
                                        disabled={!isCompanyAdmin}
                                        checked={notify.emailEnabled}
                                        onChange={(e) => setNotify((p) => ({ ...p, emailEnabled: e.target.checked }))}
                                        className="w-4 h-4 accent-indigo-600"
                                    />
                                </label>
                                <input
                                    type="text"
                                    disabled={!isCompanyAdmin || !notify.emailEnabled}
                                    value={notify.notifyEmails}
                                    onChange={(e) => setNotify((p) => ({ ...p, notifyEmails: e.target.value }))}
                                    placeholder="Recipient emails (comma-separated, e.g. sales@company.com)"
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none disabled:opacity-50"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>

                            <div className="p-4 rounded-xl border space-y-2.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="text-xs font-bold" style={{ color: T.textPrimary }}>Send WhatsApp Alert</span>
                                    <input
                                        type="checkbox"
                                        disabled={!isCompanyAdmin}
                                        checked={notify.whatsappEnabled}
                                        onChange={(e) => setNotify((p) => ({ ...p, whatsappEnabled: e.target.checked }))}
                                        className="w-4 h-4 accent-indigo-600"
                                    />
                                </label>
                                <input
                                    type="text"
                                    disabled={!isCompanyAdmin || !notify.whatsappEnabled}
                                    value={notify.notifyWhatsappNumbers}
                                    onChange={(e) => setNotify((p) => ({ ...p, notifyWhatsappNumbers: e.target.value }))}
                                    placeholder="WhatsApp numbers (comma-separated, e.g. 9876543210)"
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none disabled:opacity-50"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                />
                                <input
                                    type="text"
                                    disabled={!isCompanyAdmin || !notify.whatsappEnabled}
                                    value={notify.whatsappTemplate}
                                    onChange={(e) => setNotify((p) => ({ ...p, whatsappTemplate: e.target.value }))}
                                    placeholder="Optional Meta template name (blank = direct text)"
                                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none disabled:opacity-50"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                />
                            </div>
                        </div>

                        {isCompanyAdmin && (
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={saveNotifications}
                                    disabled={savingNotify}
                                    className="crm-btn-primary text-xs px-4 py-2"
                                >
                                    {savingNotify ? 'Saving...' : 'Save Alert Rules'}
                                </button>
                            </div>
                        )}
                    </div>
                </>
            )}

            {showMapper && (
                <div className="rounded-2xl border p-5 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <div>
                        <h3 className="text-sm font-black flex items-center gap-2" style={{ color: T.textPrimary }}>
                            <AppIcon name="hub" className="text-[18px]" style={{ color: T.primary }} />
                            Custom Payload Field Mapper (Zapier / Pabbly / TradeIndia / Custom Forms)
                        </h3>
                        <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                            If an external tool sends non-standard JSON key names, map them below to your CRM Lead columns.
                        </p>
                    </div>

                    {inboundWebhookUrl && (
                        <div className="p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                            <div className="min-w-0">
                                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                    Custom Source Endpoint (Same Inbound Webhook)
                                </div>
                                <code className="text-[11px] block truncate mt-0.5" style={{ color: T.textPrimary }}>
                                    {inboundWebhookUrl}?source=MASTER
                                </code>
                            </div>
                            <button
                                type="button"
                                onClick={() => copyText(`${inboundWebhookUrl}?source=MASTER`, 'Mapped Webhook URL')}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer shrink-0 self-start sm:self-auto"
                                style={{ background: T.primaryDim, color: T.primaryText }}
                            >
                                Copy URL
                            </button>
                        </div>
                    )}

                    <div>
                        <div className="text-xs font-bold mb-2.5" style={{ color: T.textSecondary }}>
                            Column Mapper (CRM Lead Field ← External JSON Key Path)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {CRM_MAP_FIELDS.map((f) => (
                                <div key={f.key} className="p-2.5 rounded-xl border" style={{ borderColor: T.border, background: T.bg }}>
                                    <div className="text-[11px] font-bold mb-1" style={{ color: T.textMuted }}>{f.label}</div>
                                    <input
                                        type="text"
                                        disabled={!isCompanyAdmin}
                                        value={mapping[f.key] || ''}
                                        onChange={(e) => setMapping((p) => ({ ...p, [f.key]: e.target.value }))}
                                        placeholder={f.placeholder}
                                        className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none"
                                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                            ))}
                        </div>
                        {isCompanyAdmin && (
                            <div className="flex justify-end mt-4">
                                <button
                                    type="button"
                                    onClick={saveMapper}
                                    disabled={savingMapper}
                                    className="crm-btn-primary text-xs px-4 py-2"
                                >
                                    {savingMapper ? 'Saving...' : 'Save Field Mapping'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
