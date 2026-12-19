import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
    IconPlug,
    IconCopy,
    IconCheck,
    IconEye,
    IconEyeOff,
    IconRefresh,
    IconBuildingStore,
    IconBriefcase,
    IconDeviceFloppy,
    IconTrash,
    IconAlertTriangle,
    IconCode,
    IconInfoCircle,
    IconCloudDownload,
    IconClock,
    IconExternalLink,
    IconChevronDown,
    IconChevronUp,
    IconMail,
    IconWebhook,
} from '@tabler/icons-react'
import { toast } from 'react-hot-toast'
import { T } from '../../constants/theme'
import { companyIntegrationsAPI } from '../../api/integrations'
import { extractApiErrorMessage } from '../../api'
import ConfirmModal from '../ui/ConfirmModal'
import WebFormBuilderSection from './WebFormBuilderSection'
import OutboundWebhooksSection from './OutboundWebhooksSection'
import MetaLeadAdsSection from './MetaLeadAdsSection'
import CompanyChannelsAndMasterSection from './CompanyChannelsAndMasterSection'

async function copyToClipboard(text) {
    if (!text) return false
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text)
            return true
        }
    } catch {
        // Fallback below
    }
    try {
        const textArea = document.createElement('textarea')
        textArea.value = text
        textArea.style.position = 'fixed'
        textArea.style.left = '-999999px'
        textArea.style.top = '-999999px'
        document.body.appendChild(textArea)
        textArea.focus()
        textArea.select()
        const successful = document.execCommand('copy')
        textArea.remove()
        return Boolean(successful)
    } catch {
        return false
    }
}

function formatLastSync(isoString) {
    if (!isoString) return 'Never'
    try {
        const d = new Date(isoString)
        if (isNaN(d.getTime())) return isoString
        return d.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
    } catch {
        return isoString
    }
}

const INTEGRATION_TABS = [
    { id: 'sources', label: 'Lead Portals', icon: IconBuildingStore },
    { id: 'webform', label: 'Web Form Builder', icon: IconCode },
    { id: 'channels', label: 'Email, WhatsApp & Alerts', icon: IconMail },
    { id: 'webhooks', label: 'Field Mapper & Webhooks', icon: IconWebhook },
]

export default function CompanyIntegrationsSettings() {
    const [searchParams, setSearchParams] = useSearchParams()
    const tabParam = searchParams.get('tab')
    const activeTab = INTEGRATION_TABS.some((tab) => tab.id === tabParam) ? tabParam : 'sources'
    const [loading, setLoading] = useState(true)
    const [integrations, setIntegrations] = useState({
        webhookApiKey: '',
        webhookUrl: '',
        indiamartCrmKey: '',
        indiamartEnabled: false,
        lastIndiamartSyncAt: null,
        sulekhaWebhookSecret: '',
        sulekhaEnabled: false,
    })

    const [indiamartKeyInput, setIndiamartKeyInput] = useState('')
    const [sulekhaSecretInput, setSulekhaSecretInput] = useState('')

    const [showApiKey, setShowApiKey] = useState(false)
    const [showIndiamartKey, setShowIndiamartKey] = useState(false)
    const [showSulekhaSecret, setShowSulekhaSecret] = useState(false)
    const [showIndiamartGuide, setShowIndiamartGuide] = useState(false)
    const [showSulekhaGuide, setShowSulekhaGuide] = useState(false)

    const [copiedUrl, setCopiedUrl] = useState(false)
    const [copiedKey, setCopiedKey] = useState(false)
    const [copiedSulekhaUrl, setCopiedSulekhaUrl] = useState(false)
    const [copiedIndiamartWebhook, setCopiedIndiamartWebhook] = useState(false)

    const [regeneratingKey, setRegeneratingKey] = useState(false)
    const [savingIndiamart, setSavingIndiamart] = useState(false)
    const [syncingIndiamart, setSyncingIndiamart] = useState(false)
    const [savingSulekha, setSavingSulekha] = useState(false)
    const [confirmModal, setConfirmModal] = useState(null)
    const [errorMsg, setErrorMsg] = useState('')

    const loadIntegrations = async () => {
        setLoading(true)
        setErrorMsg('')
        try {
            const res = await companyIntegrationsAPI.getIntegrations()
            const data = res.data || {}
            setIntegrations(data)
            setIndiamartKeyInput(data.indiamartCrmKey || '')
            setSulekhaSecretInput(data.sulekhaWebhookSecret || '')
        } catch (err) {
            setErrorMsg(extractApiErrorMessage(err, 'Failed to load company integrations'))
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        let cancelled = false
        companyIntegrationsAPI.getIntegrations()
            .then((res) => {
                if (cancelled) return
                const data = res.data || {}
                setIntegrations(data)
                setIndiamartKeyInput(data.indiamartCrmKey || '')
                setSulekhaSecretInput(data.sulekhaWebhookSecret || '')
            })
            .catch((err) => {
                if (!cancelled) setErrorMsg(extractApiErrorMessage(err, 'Failed to load company integrations'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => { cancelled = true }
    }, [])

    const getResolvedWebhookUrl = () => {
        let url = integrations.webhookUrl || `${window.location.origin}/api/webhooks/inbound/${integrations.webhookApiKey}`
        if (typeof window !== 'undefined' && window.location.protocol === 'https:' && url.startsWith('http://')) {
            url = url.replace('http://', 'https://')
        }
        return url
    }

    const handleCopyUrl = async () => {
        const ok = await copyToClipboard(getResolvedWebhookUrl())
        if (ok) {
            setCopiedUrl(true)
            toast.success('Inbound Webhook URL copied')
            setTimeout(() => setCopiedUrl(false), 2000)
        }
    }

    const handleCopyKey = async () => {
        const ok = await copyToClipboard(integrations.webhookApiKey)
        if (ok) {
            setCopiedKey(true)
            toast.success('Webhook API Key copied')
            setTimeout(() => setCopiedKey(false), 2000)
        }
    }

    const triggerRegenerateConfirm = () => {
        setConfirmModal({
            title: 'Regenerate Inbound Webhook Key',
            message:
                'Regenerating your webhook API key will immediately invalidate the current URL. Update any website forms or external integrations after regenerating. Continue?',
            confirmText: 'Regenerate Key',
            confirmColor: '#DC2626',
            action: executeRegenerateKey,
        })
    }

    const executeRegenerateKey = async () => {
        setRegeneratingKey(true)
        try {
            const res = await companyIntegrationsAPI.regenerateWebhookKey()
            setIntegrations(res.data)
            toast.success('New webhook key generated')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to regenerate webhook key'))
        } finally {
            setRegeneratingKey(false)
            setConfirmModal(null)
        }
    }

    const handleSaveIndiamart = async () => {
        if (!indiamartKeyInput.trim()) {
            toast.error('Please enter an IndiaMART CRM Key')
            return
        }
        setSavingIndiamart(true)
        try {
            const res = await companyIntegrationsAPI.updateIndiamart({
                crmKey: indiamartKeyInput.trim(),
                enabled: true,
            })
            setIntegrations(res.data)
            setIndiamartKeyInput(res.data.indiamartCrmKey || '')
            toast.success('IndiaMART configuration saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save IndiaMART configuration'))
        } finally {
            setSavingIndiamart(false)
        }
    }

    const handleSyncIndiamartNow = async () => {
        if (!integrations.indiamartEnabled && !indiamartKeyInput.trim()) {
            toast.error('Please save your IndiaMART CRM Key first')
            return
        }
        setSyncingIndiamart(true)
        try {
            const res = await companyIntegrationsAPI.syncIndiamartNow()
            const data = res.data || {}
            toast.success(data.message || 'IndiaMART leads synced!')
            if (data.lastIndiamartSyncAt) {
                setIntegrations(prev => ({ ...prev, lastIndiamartSyncAt: data.lastIndiamartSyncAt }))
            } else {
                loadIntegrations()
            }
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to sync IndiaMART leads'))
        } finally {
            setSyncingIndiamart(false)
        }
    }

    const triggerClearIndiamart = () => {
        setConfirmModal({
            title: 'Clear IndiaMART Integration',
            message: 'Remove the saved IndiaMART CRM Key? New IndiaMART leads will stop syncing until reconfigured.',
            confirmText: 'Clear Key',
            confirmColor: '#DC2626',
            action: async () => {
                setSavingIndiamart(true)
                try {
                    const res = await companyIntegrationsAPI.clearIndiamart()
                    setIntegrations(res.data)
                    setIndiamartKeyInput('')
                    toast.success('IndiaMART integration cleared')
                } catch (err) {
                    toast.error(extractApiErrorMessage(err, 'Failed to clear IndiaMART integration'))
                } finally {
                    setSavingIndiamart(false)
                    setConfirmModal(null)
                }
            },
        })
    }

    const handleSaveSulekha = async () => {
        if (!sulekhaSecretInput.trim()) {
            toast.error('Please enter a Sulekha Webhook Secret')
            return
        }
        setSavingSulekha(true)
        try {
            const res = await companyIntegrationsAPI.updateSulekha({
                webhookSecret: sulekhaSecretInput.trim(),
                enabled: true,
            })
            setIntegrations(res.data)
            setSulekhaSecretInput(res.data.sulekhaWebhookSecret || '')
            toast.success('Sulekha secret saved')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save Sulekha configuration'))
        } finally {
            setSavingSulekha(false)
        }
    }

    const triggerClearSulekha = () => {
        setConfirmModal({
            title: 'Clear Sulekha Integration',
            message: 'Remove the Sulekha Webhook Secret?',
            confirmText: 'Clear Secret',
            confirmColor: '#DC2626',
            action: async () => {
                setSavingSulekha(true)
                try {
                    const res = await companyIntegrationsAPI.clearSulekha()
                    setIntegrations(res.data)
                    setSulekhaSecretInput('')
                    toast.success('Sulekha integration cleared')
                } catch (err) {
                    toast.error(extractApiErrorMessage(err, 'Failed to clear Sulekha integration'))
                } finally {
                    setSavingSulekha(false)
                    setConfirmModal(null)
                }
            },
        })
    }

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center p-16 gap-3">
                <div className="animate-spin rounded-full h-9 w-9 border-b-2" style={{ borderColor: T.primary }}></div>
                <p className="text-xs font-semibold" style={{ color: T.textSecondary }}>Loading integrations...</p>
            </div>
        )
    }

    const activeWebhookUrl = getResolvedWebhookUrl()

    return (
        <div className="flex flex-col gap-6 max-w-5xl">
            {errorMsg && (
                <div className="flex items-center gap-2 p-4 rounded-xl text-xs font-semibold"
                    style={{ background: T.errorDim, color: T.error, border: `1px solid ${T.error}30` }}>
                    <IconAlertTriangle size={16} />
                    <span>{errorMsg}</span>
                </div>
            )}

            {/* Category Tabs + Refresh */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-2 rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full scrollbar-none">
                    {INTEGRATION_TABS.map(tab => {
                        const Icon = tab.icon
                        const active = activeTab === tab.id
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setSearchParams({ tab: tab.id }, { replace: true })}
                                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0"
                                style={{
                                    background: active ? T.primary : 'transparent',
                                    color: active ? '#fff' : T.textSecondary,
                                }}
                            >
                                <Icon size={15} />
                                <span>{tab.label}</span>
                            </button>
                        )
                    })}
                </div>
                <button
                    type="button"
                    onClick={loadIntegrations}
                    disabled={loading}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0"
                    style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textSecondary }}
                >
                    <IconRefresh size={14} className={loading ? 'animate-spin' : ''} />
                    Refresh
                </button>
            </div>

            {activeTab === 'sources' && (
                <div className="flex flex-col gap-6">
                    {/* Website Inbound Webhook */}
                    <div className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b"
                            style={{ borderColor: T.border, background: T.surfaceRaised }}>
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                    style={{ background: 'rgba(37,99,235,0.12)', color: '#2563EB' }}>
                                    <IconPlug size={20} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>Inbound Lead Webhook URL</h4>
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider"
                                            style={{ background: 'rgba(22,163,74,0.12)', color: '#16A34A' }}>
                                            Active
                                        </span>
                                    </div>
                                    <p className="text-xs mt-0.5" style={{ color: T.textSecondary }}>
                                        Single endpoint for website forms, WordPress, custom integrations, and portal webhook pushes.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-6 flex flex-col gap-4">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                    Webhook URL (POST JSON: name, email, phone, company, message)
                                </label>
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 px-3.5 py-2.5 rounded-xl border text-xs font-mono select-all overflow-x-auto whitespace-nowrap scrollbar-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}>
                                        {activeWebhookUrl}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleCopyUrl}
                                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                                        style={{ background: copiedUrl ? '#16A34A' : T.primary, color: '#fff' }}
                                    >
                                        {copiedUrl ? <IconCheck size={14} /> : <IconCopy size={14} />}
                                        <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
                                    </button>
                                </div>
                            </div>

                            <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                        Webhook API Key
                                    </label>
                                    <button
                                        type="button"
                                        onClick={triggerRegenerateConfirm}
                                        disabled={regeneratingKey}
                                        className="flex items-center gap-1 text-[11px] font-bold hover:underline cursor-pointer"
                                        style={{ color: T.error }}
                                    >
                                        <IconRefresh size={12} className={regeneratingKey ? 'animate-spin' : ''} />
                                        Regenerate Key
                                    </button>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="relative flex-1">
                                        <input
                                            type={showApiKey ? 'text' : 'password'}
                                            readOnly
                                            value={integrations.webhookApiKey || ''}
                                            className="w-full px-3.5 py-2.5 pr-10 rounded-xl border text-xs font-mono outline-none select-all"
                                            style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowApiKey(p => !p)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                                            style={{ color: T.textMuted }}
                                        >
                                            {showApiKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleCopyKey}
                                        className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border shrink-0 cursor-pointer"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    >
                                        {copiedKey ? <IconCheck size={14} className="text-green-500" /> : <IconCopy size={14} />}
                                        <span>{copiedKey ? 'Copied' : 'Copy Key'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* IndiaMART */}
                    <div className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b"
                            style={{ borderColor: T.border, background: T.surfaceRaised }}>
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                    style={{ background: 'rgba(14,91,142,0.12)', color: '#0E5B8E' }}>
                                    <IconBuildingStore size={20} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>IndiaMART Lead Sync</h4>
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider"
                                            style={{
                                                background: integrations.indiamartEnabled ? 'rgba(22,163,74,0.12)' : 'rgba(100,116,139,0.12)',
                                                color: integrations.indiamartEnabled ? '#16A34A' : T.textMuted,
                                            }}>
                                            {integrations.indiamartEnabled ? 'Active (Every 10m)' : 'Not Configured'}
                                        </span>
                                    </div>
                                    <p className="text-xs mt-0.5" style={{ color: T.textSecondary }}>
                                        Auto-polls inquiries from your IndiaMART Seller account with duplicate protection.
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                {integrations.indiamartEnabled && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={handleSyncIndiamartNow}
                                            disabled={syncingIndiamart}
                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-60"
                                            style={{ background: T.surface, borderColor: T.primary, color: T.primary }}
                                        >
                                            <IconCloudDownload size={14} className={syncingIndiamart ? 'animate-bounce' : ''} />
                                            {syncingIndiamart ? 'Syncing...' : 'Sync Now'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={triggerClearIndiamart}
                                            disabled={savingIndiamart || syncingIndiamart}
                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                                            style={{ background: T.errorDim, borderColor: `${T.error}30`, color: T.error }}
                                        >
                                            <IconTrash size={13} /> Clear
                                        </button>
                                    </>
                                )}
                                <button
                                    type="button"
                                    onClick={handleSaveIndiamart}
                                    disabled={savingIndiamart || syncingIndiamart}
                                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                                    style={{ background: T.primary }}
                                >
                                    <IconDeviceFloppy size={13} />
                                    {savingIndiamart ? 'Saving...' : 'Save Key'}
                                </button>
                            </div>
                        </div>

                        <div className="p-6 flex flex-col gap-4">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                    IndiaMART CRM Key (GLUSR_CRM_KEY)
                                </label>
                                <div className="relative">
                                    <input
                                        type={showIndiamartKey ? 'text' : 'password'}
                                        value={indiamartKeyInput}
                                        onChange={(e) => setIndiamartKeyInput(e.target.value)}
                                        placeholder="Enter GLUSR_CRM_KEY from seller.indiamart.com"
                                        className="w-full px-3.5 py-2.5 pr-10 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowIndiamartKey(p => !p)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                                        style={{ color: T.textMuted }}
                                    >
                                        {showIndiamartKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                                    </button>
                                </div>
                            </div>

                            {integrations.indiamartEnabled && (
                                <div className="flex items-center gap-2 text-xs px-3.5 py-2.5 rounded-xl border" style={{ background: 'rgba(14,91,142,0.06)', borderColor: 'rgba(14,91,142,0.18)', color: T.textPrimary }}>
                                    <IconClock size={15} className="text-[#0E5B8E]" />
                                    <span>Last Polled: <strong>{formatLastSync(integrations.lastIndiamartSyncAt)}</strong></span>
                                </div>
                            )}

                            <div>
                                <button
                                    type="button"
                                    onClick={() => setShowIndiamartGuide(v => !v)}
                                    className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                                    style={{ color: T.textSecondary }}
                                >
                                    <IconInfoCircle size={14} className="text-blue-500" />
                                    <span>How to get your IndiaMART key</span>
                                    {showIndiamartGuide ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                                </button>
                                {showIndiamartGuide && (
                                    <div className="mt-2.5 rounded-xl p-4 border space-y-2 text-xs" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle, color: T.textSecondary }}>
                                        <ol className="list-decimal list-inside space-y-1">
                                            <li>Log in to <a href="https://seller.indiamart.com" target="_blank" rel="noopener noreferrer" className="text-blue-500 underline inline-flex items-center gap-0.5">seller.indiamart.com <IconExternalLink size={11} /></a>.</li>
                                            <li>Open <strong>Lead Manager → CRM Integration / Pull API</strong> and copy your <strong>GLUSR_CRM_KEY</strong>.</li>
                                            <li>Paste the key above and click <strong>Save Key</strong>.</li>
                                        </ol>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                if (await copyToClipboard(activeWebhookUrl)) {
                                                    setCopiedIndiamartWebhook(true)
                                                    setTimeout(() => setCopiedIndiamartWebhook(false), 2000)
                                                    toast.success('Push Webhook URL copied')
                                                }
                                            }}
                                            className="inline-flex items-center gap-1 font-bold text-blue-500 hover:underline cursor-pointer"
                                        >
                                            {copiedIndiamartWebhook ? <IconCheck size={12} /> : <IconCopy size={12} />}
                                            <span>Copy Push Webhook URL instead</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Sulekha */}
                    <div className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b"
                            style={{ borderColor: T.border, background: T.surfaceRaised }}>
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                    style={{ background: 'rgba(231,76,60,0.12)', color: '#E74C3C' }}>
                                    <IconBriefcase size={20} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>Sulekha Leads (Webhook Push)</h4>
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider"
                                            style={{
                                                background: integrations.sulekhaEnabled ? 'rgba(22,163,74,0.12)' : 'rgba(234,179,8,0.12)',
                                                color: integrations.sulekhaEnabled ? '#16A34A' : '#CA8A04',
                                            }}>
                                            {integrations.sulekhaEnabled ? 'Secret Active' : 'Ready for Push'}
                                        </span>
                                    </div>
                                    <p className="text-xs mt-0.5" style={{ color: T.textSecondary }}>
                                        Receive real-time service inquiries from the Sulekha Business Partner Portal.
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                {integrations.sulekhaEnabled && (
                                    <button
                                        type="button"
                                        onClick={triggerClearSulekha}
                                        disabled={savingSulekha}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                                        style={{ background: T.errorDim, borderColor: `${T.error}30`, color: T.error }}
                                    >
                                        <IconTrash size={13} /> Clear
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleSaveSulekha}
                                    disabled={savingSulekha}
                                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                                    style={{ background: T.primary }}
                                >
                                    <IconDeviceFloppy size={13} />
                                    {savingSulekha ? 'Saving...' : 'Save Secret'}
                                </button>
                            </div>
                        </div>

                        <div className="p-6 flex flex-col gap-4">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                    Sulekha Forwarding URL
                                </label>
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 px-3.5 py-2.5 rounded-xl border text-xs font-mono select-all overflow-x-auto whitespace-nowrap scrollbar-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}>
                                        {activeWebhookUrl}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            if (await copyToClipboard(activeWebhookUrl)) {
                                                setCopiedSulekhaUrl(true)
                                                setTimeout(() => setCopiedSulekhaUrl(false), 2000)
                                                toast.success('Sulekha Webhook URL copied')
                                            }
                                        }}
                                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                                        style={{ background: copiedSulekhaUrl ? '#16A34A' : '#E74C3C', color: '#fff' }}
                                    >
                                        {copiedSulekhaUrl ? <IconCheck size={14} /> : <IconCopy size={14} />}
                                        <span>{copiedSulekhaUrl ? 'Copied' : 'Copy URL'}</span>
                                    </button>
                                </div>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>
                                    Verification Secret Token (Optional)
                                </label>
                                <div className="relative">
                                    <input
                                        type={showSulekhaSecret ? 'text' : 'password'}
                                        value={sulekhaSecretInput}
                                        onChange={(e) => setSulekhaSecretInput(e.target.value)}
                                        placeholder="Enter Sulekha webhook secret if configured"
                                        className="w-full px-3.5 py-2.5 pr-10 rounded-xl border text-xs font-mono outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowSulekhaSecret(p => !p)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                                        style={{ color: T.textMuted }}
                                    >
                                        {showSulekhaSecret ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                                    </button>
                                </div>
                            </div>

                            <div>
                                <button
                                    type="button"
                                    onClick={() => setShowSulekhaGuide(v => !v)}
                                    className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                                    style={{ color: T.textSecondary }}
                                >
                                    <IconInfoCircle size={14} className="text-red-500" />
                                    <span>How to connect Sulekha</span>
                                    {showSulekhaGuide ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                                </button>
                                {showSulekhaGuide && (
                                    <ol className="mt-2.5 rounded-xl p-4 border text-xs list-decimal list-inside space-y-1" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle, color: T.textSecondary }}>
                                        <li>Log in to <a href="https://business.sulekha.com" target="_blank" rel="noopener noreferrer" className="text-red-500 underline inline-flex items-center gap-0.5">business.sulekha.com <IconExternalLink size={11} /></a>.</li>
                                        <li>Go to <strong>Settings → CRM & Lead Forwarding → Webhook Push</strong> and paste the URL above.</li>
                                        <li>If Sulekha gives you a token/secret, paste it above and click <strong>Save Secret</strong>.</li>
                                    </ol>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Facebook / Meta Lead Ads */}
                    <MetaLeadAdsSection
                        key={integrations?.metaPageId || ''}
                        integrations={integrations}
                        onUpdated={setIntegrations}
                    />
                </div>
            )}

            {activeTab === 'webform' && (
                <WebFormBuilderSection webhookUrl={activeWebhookUrl} />
            )}

            {activeTab === 'channels' && (
                <CompanyChannelsAndMasterSection
                    key={`ch-${integrations?.googleClientId || ''}-${integrations?.whatsappPhoneNumberId || ''}-${integrations?.leadNotifyEmailEnabled}-${integrations?.leadNotifyWhatsappEnabled}`}
                    integrations={integrations}
                    onUpdated={setIntegrations}
                    mode="channels"
                />
            )}

            {activeTab === 'webhooks' && (
                <div className="flex flex-col gap-6">
                    <CompanyChannelsAndMasterSection
                        key={`map-${JSON.stringify(integrations?.leadFieldMapping || {})}`}
                        integrations={integrations}
                        onUpdated={setIntegrations}
                        mode="mapper"
                        inboundWebhookUrl={activeWebhookUrl}
                    />
                    <OutboundWebhooksSection />
                </div>
            )}

            {confirmModal && (
                <ConfirmModal
                    isOpen={Boolean(confirmModal)}
                    title={confirmModal.title}
                    message={confirmModal.message}
                    confirmText={confirmModal.confirmText}
                    confirmColor={confirmModal.confirmColor}
                    onConfirm={confirmModal.action}
                    onCancel={() => setConfirmModal(null)}
                />
            )}
        </div>
    )
}
