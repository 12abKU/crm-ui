import { useState, useEffect } from 'react'
import { useSelector } from 'react-redux'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import { companyIntegrationsAPI } from '../../api/integrations'
import { extractApiErrorMessage } from '../../api'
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

export default function CompanyChannelsAndMasterSection({ integrations, onUpdated }) {
    const role = useSelector((s) => s.auth?.role)
    const isCompanyAdmin = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN'

    // Google / Gmail
    const [google, setGoogle] = useState({
        clientId: integrations?.googleClientId || '',
        clientSecret: '',
        redirectUri: integrations?.googleRedirectUri || `${window.location.origin}/api/gmail/callback`,
    })
    const [savingGoogle, setSavingGoogle] = useState(false)

    // WhatsApp
    const [whatsapp, setWhatsapp] = useState({
        phoneNumberId: integrations?.whatsappPhoneNumberId || '',
        businessAccountId: integrations?.whatsappBusinessAccountId || '',
        accessToken: '',
        verifyToken: integrations?.whatsappVerifyToken || '',
    })
    const [savingWhatsapp, setSavingWhatsapp] = useState(false)

    // Lead Arrival Alerts
    const [notify, setNotify] = useState({
        emailEnabled: Boolean(integrations?.leadNotifyEmailEnabled),
        whatsappEnabled: Boolean(integrations?.leadNotifyWhatsappEnabled),
        notifyEmails: integrations?.leadNotifyEmails || '',
        notifyWhatsappNumbers: integrations?.leadNotifyWhatsappNumbers || '',
        whatsappTemplate: integrations?.leadNotifyWhatsappTemplate || '',
    })
    const [savingNotify, setSavingNotify] = useState(false)

    // Master Field Mapper
    const [mapping, setMapping] = useState(() => ({ ...(integrations?.leadFieldMapping || {}) }))
    const [savingMapper, setSavingMapper] = useState(false)

    // Queue Load Status
    const [queueStatus, setQueueStatus] = useState(null)
    const [loadingQueue, setLoadingQueue] = useState(false)

    const refreshQueueStatus = async () => {
        setLoadingQueue(true)
        try {
            const res = await companyIntegrationsAPI.getQueueStatus()
            setQueueStatus(res.data)
        } catch {
            setQueueStatus(null)
        } finally {
            setLoadingQueue(false)
        }
    }

    useEffect(() => {
        let cancelled = false
        companyIntegrationsAPI.getQueueStatus()
            .then((res) => {
                if (!cancelled) setQueueStatus(res.data)
            })
            .catch(() => {
                if (!cancelled) setQueueStatus(null)
            })
        return () => {
            cancelled = true
        }
    }, [])

    const copyText = async (txt, label) => {
        if (!txt) return
        try {
            await navigator.clipboard.writeText(txt)
            toast.success(`${label} copied`)
        } catch {
            toast.error('Copy failed')
        }
    }

    const saveGoogle = async () => {
        setSavingGoogle(true)
        try {
            const res = await companyIntegrationsAPI.updateGoogle(google)
            onUpdated?.(res.data)
            setGoogle((p) => ({ ...p, clientSecret: '' }))
            toast.success('Company Gmail / Google OAuth keys saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save Google keys'))
        } finally {
            setSavingGoogle(false)
        }
    }

    const clearGoogle = async () => {
        setSavingGoogle(true)
        try {
            const res = await companyIntegrationsAPI.clearGoogle()
            onUpdated?.(res.data)
            setGoogle({ clientId: '', clientSecret: '', redirectUri: `${window.location.origin}/api/gmail/callback` })
            toast.success('Company Google keys cleared')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to clear Google keys'))
        } finally {
            setSavingGoogle(false)
        }
    }

    const saveWhatsapp = async () => {
        setSavingWhatsapp(true)
        try {
            const res = await companyIntegrationsAPI.updateWhatsapp(whatsapp)
            onUpdated?.(res.data)
            setWhatsapp((p) => ({ ...p, accessToken: '' }))
            toast.success('Company WhatsApp Cloud API keys saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save WhatsApp keys'))
        } finally {
            setSavingWhatsapp(false)
        }
    }

    const clearWhatsapp = async () => {
        setSavingWhatsapp(true)
        try {
            const res = await companyIntegrationsAPI.clearWhatsapp()
            onUpdated?.(res.data)
            setWhatsapp({ phoneNumberId: '', businessAccountId: '', accessToken: '', verifyToken: '' })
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
            toast.success('Master Lead field mapping saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save field mapping'))
        } finally {
            setSavingMapper(false)
        }
    }

    return (
        <div className="space-y-6 mt-6">
            {/* ── 1. Self-Service Company Email (Google) & WhatsApp Keys ── */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Google / Gmail */}
                <div className="rounded-2xl border p-5 space-y-4" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                Company Email (Google / Gmail OAuth)
                            </h3>
                            <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                {integrations?.googleConfigured ? 'Configured by Company Admin' : 'Not configured yet'}
                            </p>
                        </div>
                        <span
                            className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                            style={{
                                background: integrations?.googleConfigured ? 'rgba(16,185,129,0.14)' : T.surfaceHigh,
                                color: integrations?.googleConfigured ? '#10B981' : T.textMuted,
                            }}
                        >
                            {integrations?.googleConfigured ? 'Active' : 'Setup Required'}
                        </span>
                    </div>

                    <div className="space-y-3">
                        <input
                            type="text"
                            disabled={!isCompanyAdmin}
                            value={google.clientId}
                            onChange={(e) => setGoogle((p) => ({ ...p, clientId: e.target.value }))}
                            placeholder="Google OAuth Client ID"
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="password"
                            disabled={!isCompanyAdmin}
                            value={google.clientSecret}
                            onChange={(e) => setGoogle((p) => ({ ...p, clientSecret: e.target.value }))}
                            placeholder={integrations?.googleConfigured ? '•••••••• (leave blank to keep existing)' : 'Google Client Secret'}
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="text"
                            disabled={!isCompanyAdmin}
                            value={google.redirectUri}
                            onChange={(e) => setGoogle((p) => ({ ...p, redirectUri: e.target.value }))}
                            placeholder="Redirect URI (e.g. https://crm.iinventive.com/api/gmail/callback)"
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    {isCompanyAdmin && (
                        <div className="flex items-center justify-end gap-2">
                            {integrations?.googleConfigured && (
                                <button
                                    type="button"
                                    onClick={clearGoogle}
                                    disabled={savingGoogle}
                                    className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                                    style={{ borderColor: T.border, color: '#EF4444' }}
                                >
                                    Clear
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={saveGoogle}
                                disabled={savingGoogle}
                                className="crm-btn-primary text-xs px-4 py-1.5"
                            >
                                {savingGoogle ? 'Saving...' : 'Save Gmail Keys'}
                            </button>
                        </div>
                    )}
                </div>

                {/* WhatsApp Business Cloud API */}
                <div className="rounded-2xl border p-5 space-y-4" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                                Company WhatsApp Business Cloud API
                            </h3>
                            <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                                {integrations?.whatsappConfigured ? 'Configured by Company Admin' : 'Not configured yet'}
                            </p>
                        </div>
                        <span
                            className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                            style={{
                                background: integrations?.whatsappConfigured ? 'rgba(16,185,129,0.14)' : T.surfaceHigh,
                                color: integrations?.whatsappConfigured ? '#10B981' : T.textMuted,
                            }}
                        >
                            {integrations?.whatsappConfigured ? 'Active' : 'Setup Required'}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                            type="text"
                            disabled={!isCompanyAdmin}
                            value={whatsapp.phoneNumberId}
                            onChange={(e) => setWhatsapp((p) => ({ ...p, phoneNumberId: e.target.value }))}
                            placeholder="Phone Number ID"
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="text"
                            disabled={!isCompanyAdmin}
                            value={whatsapp.businessAccountId}
                            onChange={(e) => setWhatsapp((p) => ({ ...p, businessAccountId: e.target.value }))}
                            placeholder="Business Account ID"
                            className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="password"
                            disabled={!isCompanyAdmin}
                            value={whatsapp.accessToken}
                            onChange={(e) => setWhatsapp((p) => ({ ...p, accessToken: e.target.value }))}
                            placeholder={integrations?.whatsappConfigured ? '•••••••• (keep existing)' : 'System User Access Token'}
                            className="sm:col-span-2 w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="text"
                            disabled={!isCompanyAdmin}
                            value={whatsapp.verifyToken}
                            onChange={(e) => setWhatsapp((p) => ({ ...p, verifyToken: e.target.value }))}
                            placeholder="Webhook Verify Token"
                            className="sm:col-span-2 w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    {isCompanyAdmin && (
                        <div className="flex items-center justify-end gap-2">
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
                                className="crm-btn-primary text-xs px-4 py-1.5"
                            >
                                {savingWhatsapp ? 'Saving...' : 'Save WhatsApp Keys'}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* ── 2. Instant Lead Arrival Notifications (Email / WhatsApp / Both) ── */}
            <div className="rounded-2xl border p-5 space-y-4" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-black flex items-center gap-2" style={{ color: T.textPrimary }}>
                            <AppIcon name="notifications" className="text-[18px]" style={{ color: T.primary }} />
                            Lead Arrival Notifications (All Sources)
                        </h3>
                        <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                            Automatically send new lead details over Email, WhatsApp, or both whenever a lead enters from Website, IndiaMART, Sulekha, Meta, or Master Webhook.
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl border space-y-2.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                        <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-xs font-bold" style={{ color: T.textPrimary }}>Send Email Notification</span>
                            <input
                                type="checkbox"
                                disabled={!isCompanyAdmin}
                                checked={notify.emailEnabled}
                                onChange={(e) => setNotify((p) => ({ ...p, emailEnabled: e.target.checked }))}
                            />
                        </label>
                        <input
                            type="text"
                            disabled={!isCompanyAdmin || !notify.emailEnabled}
                            value={notify.notifyEmails}
                            onChange={(e) => setNotify((p) => ({ ...p, notifyEmails: e.target.value }))}
                            placeholder="Recipient emails (comma-separated, e.g. sales@company.com)"
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                    </div>

                    <div className="p-3.5 rounded-xl border space-y-2.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                        <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-xs font-bold" style={{ color: T.textPrimary }}>Send WhatsApp Notification</span>
                            <input
                                type="checkbox"
                                disabled={!isCompanyAdmin}
                                checked={notify.whatsappEnabled}
                                onChange={(e) => setNotify((p) => ({ ...p, whatsappEnabled: e.target.checked }))}
                            />
                        </label>
                        <input
                            type="text"
                            disabled={!isCompanyAdmin || !notify.whatsappEnabled}
                            value={notify.notifyWhatsappNumbers}
                            onChange={(e) => setNotify((p) => ({ ...p, notifyWhatsappNumbers: e.target.value }))}
                            placeholder="WhatsApp numbers (comma-separated, e.g. 9876543210)"
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        />
                        <input
                            type="text"
                            disabled={!isCompanyAdmin || !notify.whatsappEnabled}
                            value={notify.whatsappTemplate}
                            onChange={(e) => setNotify((p) => ({ ...p, whatsappTemplate: e.target.value }))}
                            placeholder="Optional Meta template name (blank = direct text)"
                            className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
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
                            {savingNotify ? 'Saving...' : 'Save Notification Rules'}
                        </button>
                    </div>
                )}
            </div>

            {/* ── 3. Universal Master Lead Source + Column Mapper + Queue Ingress & Load ── */}
            <div className="rounded-2xl border p-5 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h3 className="text-sm font-black flex items-center gap-2" style={{ color: T.textPrimary }}>
                            <AppIcon name="hub" className="text-[18px]" style={{ color: T.primary }} />
                            Universal Master Lead Source, Column Mapper & Queue Buffer
                        </h3>
                        <p className="text-xs mt-0.5" style={{ color: T.textMuted }}>
                            Accepts leads from any external source (Zapier, Pabbly, TradeIndia, custom forms, or offline queue buffer). Map incoming JSON keys to CRM columns to prevent field conflicts.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={refreshQueueStatus}
                        disabled={loadingQueue}
                        className="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer"
                        style={{ borderColor: T.border, color: T.textSecondary, background: T.surfaceRaised }}
                    >
                        {loadingQueue ? 'Refreshing...' : 'Refresh Queue Load'}
                    </button>
                </div>

                {/* Master & Queue URLs */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border space-y-1.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                        <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                            Universal Master Webhook URL
                        </div>
                        <div className="flex items-center gap-2">
                            <code className="text-[11px] flex-1 truncate" style={{ color: T.textPrimary }}>
                                {integrations?.masterWebhookUrl || 'Loading...'}
                            </code>
                            <button
                                type="button"
                                onClick={() => copyText(integrations?.masterWebhookUrl, 'Master Webhook URL')}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
                                style={{ background: T.primaryDim, color: T.primaryText }}
                            >
                                Copy
                            </button>
                        </div>
                    </div>

                    <div className="p-3 rounded-xl border space-y-1.5" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                        <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                            Queue Buffer Ingress URL (Use in External Integrations)
                        </div>
                        <div className="flex items-center gap-2">
                            <code className="text-[11px] flex-1 truncate" style={{ color: T.textPrimary }}>
                                {integrations?.queueIngressUrl || 'Loading...'}
                            </code>
                            <button
                                type="button"
                                onClick={() => copyText(integrations?.queueIngressUrl, 'Queue Ingress URL')}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
                                style={{ background: T.primaryDim, color: T.primaryText }}
                            >
                                Copy
                            </button>
                        </div>
                    </div>
                </div>

                {/* Queue Load Monitor Strip */}
                {queueStatus && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="p-2.5 rounded-xl border text-xs" style={{ borderColor: T.border, background: T.bg }}>
                            <div className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Queue Mode</div>
                            <div className="font-black mt-0.5" style={{ color: T.textPrimary }}>
                                {queueStatus.running ? 'AWS SQS Active' : 'Async Buffer'}
                            </div>
                        </div>
                        <div className="p-2.5 rounded-xl border text-xs" style={{ borderColor: T.border, background: T.bg }}>
                            <div className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Queued / In-Flight</div>
                            <div className="font-black mt-0.5" style={{ color: T.primaryText }}>
                                {queueStatus.approximateQueued ?? 0} / {queueStatus.approximateInFlight ?? 0}
                            </div>
                        </div>
                        <div className="p-2.5 rounded-xl border text-xs" style={{ borderColor: T.border, background: T.bg }}>
                            <div className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Concurrency / Permits</div>
                            <div className="font-black mt-0.5" style={{ color: T.textPrimary }}>
                                {queueStatus.consumerConcurrency ?? 1} workers ({queueStatus.availablePermits ?? '-'} free)
                            </div>
                        </div>
                        <div className="p-2.5 rounded-xl border text-xs" style={{ borderColor: T.border, background: T.bg }}>
                            <div className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Processed / Failed</div>
                            <div className="font-black mt-0.5 text-emerald-500">
                                {queueStatus.processedCount ?? 0} / <span className="text-rose-500">{queueStatus.failedCount ?? 0}</span>
                            </div>
                        </div>
                    </div>
                )}

                {/* Field Mapper Grid */}
                <div>
                    <div className="text-xs font-bold mb-2.5" style={{ color: T.textSecondary }}>
                        Column Mapper (CRM Field ← External Payload JSON Path)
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
                        <div className="flex justify-end mt-3">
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
        </div>
    )
}
