import { useState } from 'react'
import { toast } from 'react-hot-toast'
import { IconBrandFacebook, IconCopy, IconCheck, IconEye, IconEyeOff } from '@tabler/icons-react'
import { T } from '../../constants/theme'
import { companyIntegrationsAPI } from '../../api/integrations'
import { extractApiErrorMessage } from '../../api'

export default function MetaLeadAdsSection({ integrations, onUpdated }) {
    const [metaAppId, setMetaAppId] = useState(integrations?.metaAppId || '')
    const [metaAppSecret, setMetaAppSecret] = useState('')
    const [metaPageToken, setMetaPageToken] = useState('')
    const [metaVerifyToken, setMetaVerifyToken] = useState(integrations?.metaVerifyToken || '')
    const [metaPageId, setMetaPageId] = useState(integrations?.metaPageId || '')
    const [showSecret, setShowSecret] = useState(false)
    const [copiedCallback, setCopiedCallback] = useState(false)
    const [saving, setSaving] = useState(false)

    const saveMeta = async (e) => {
        e.preventDefault()
        setSaving(true)
        try {
            const res = await companyIntegrationsAPI.updateMeta({
                appId: metaAppId.trim(),
                appSecret: metaAppSecret.trim() || undefined,
                pageAccessToken: metaPageToken.trim() || undefined,
                verifyToken: metaVerifyToken.trim(),
                pageId: metaPageId.trim(),
            })
            onUpdated?.(res.data)
            setMetaAppSecret('')
            setMetaPageToken('')
            toast.success('Facebook / Meta Lead Ads settings saved!')
        } catch (err) {
            toast.error(extractApiErrorMessage(err, 'Failed to save Meta settings'))
        } finally {
            setSaving(false)
        }
    }

    const handleCopyCallback = async () => {
        if (!integrations?.metaWebhookUrl) return
        try {
            await navigator.clipboard.writeText(integrations.metaWebhookUrl)
            setCopiedCallback(true)
            toast.success('Meta Callback URL copied')
            setTimeout(() => setCopiedCallback(false), 2000)
        } catch {
            toast.error('Copy failed')
        }
    }

    return (
        <form onSubmit={saveMeta} className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
            <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: T.border, background: T.surfaceRaised }}>
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-600/10 border border-blue-600/20 text-blue-600 shrink-0">
                        <IconBrandFacebook size={20} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h4 className="text-sm font-bold" style={{ color: T.textPrimary }}>Facebook / Meta Lead Ads</h4>
                            <span
                                className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider"
                                style={{
                                    background: integrations?.metaConfigured ? 'rgba(22,163,74,0.12)' : 'rgba(100,116,139,0.12)',
                                    color: integrations?.metaConfigured ? '#16A34A' : T.textMuted,
                                }}
                            >
                                {integrations?.metaConfigured ? 'Configured' : 'Not Configured'}
                            </span>
                        </div>
                        <p className="text-xs mt-0.5" style={{ color: T.textSecondary }}>
                            Receive Instagram & Facebook Instant Form leads automatically via Meta Graph webhooks.
                        </p>
                    </div>
                </div>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-50" style={{ background: '#2563EB' }}>
                    {saving ? 'Saving...' : 'Save Meta Config'}
                </button>
            </div>

            <div className="p-6 space-y-4">
                {integrations?.metaWebhookUrl && (
                    <div>
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1.5" style={{ color: T.textMuted }}>
                            Meta Webhook Callback URL
                        </label>
                        <div className="flex items-center gap-2">
                            <div className="flex-1 px-3.5 py-2.5 rounded-xl border text-xs font-mono overflow-x-auto whitespace-nowrap" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}>
                                {integrations.metaWebhookUrl}
                            </div>
                            <button
                                type="button"
                                onClick={handleCopyCallback}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold cursor-pointer shrink-0"
                                style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                            >
                                {copiedCallback ? <IconCheck size={14} className="text-emerald-500" /> : <IconCopy size={14} />}
                                {copiedCallback ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Page ID</label>
                        <input value={metaPageId} onChange={e => setMetaPageId(e.target.value)} placeholder="e.g. 1029384756" className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Webhook Verify Token</label>
                        <input value={metaVerifyToken} onChange={e => setMetaVerifyToken(e.target.value)} placeholder="Custom verify string" className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Meta App ID</label>
                        <input value={metaAppId} onChange={e => setMetaAppId(e.target.value)} placeholder="Meta App ID" className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                    <div>
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Meta App Secret</label>
                        <div className="relative">
                            <input type={showSecret ? 'text' : 'password'} value={metaAppSecret} onChange={e => setMetaAppSecret(e.target.value)} placeholder={integrations?.metaConfigured ? '•••••••• (unchanged)' : 'App Secret'} className="w-full px-3 py-2 pr-9 rounded-xl border text-xs font-mono outline-none" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }} />
                            <button type="button" onClick={() => setShowSecret(v => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer" style={{ color: T.textMuted }}>
                                {showSecret ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                            </button>
                        </div>
                    </div>
                    <div className="md:col-span-1 lg:col-span-2">
                        <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: T.textMuted }}>Page Access Token</label>
                        <input type="password" value={metaPageToken} onChange={e => setMetaPageToken(e.target.value)} placeholder={integrations?.metaConfigured ? '•••••••• (unchanged)' : 'Long-lived Page Access Token'} className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none" style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }} />
                    </div>
                </div>
            </div>
        </form>
    )
}
