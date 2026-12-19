import React, { useCallback, useEffect, useState } from 'react'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import { T } from '../../constants/theme'
import AppIcon from '../ui/AppIcon'
import SearchableSelect from '../SearchableSelect'

/**
 * Displays ERP ledger existence status for a CRM Account and lets users create
 * or link a Party Ledger directly in TallyPrime / BUSY ERP.
 */
export default function ErpAccountLedgerBanner({
    accountId,
    account,
    provider = 'TALLY_PRIME',
    initialFinancials = null,
    compact = false,
    onLedgerStatusChange,
    onLedgerReady,
}) {
    const isBusy = String(provider || '').toUpperCase() === 'BUSY_ERP'
    const erpName = isBusy ? 'BUSY ERP' : 'TallyPrime'

    const [statusData, setStatusData] = useState(initialFinancials)
    const [loading, setLoading] = useState(!initialFinancials)
    const [submitting, setSubmitting] = useState(false)
    const [showForm, setShowForm] = useState(!compact)
    const [mode, setMode] = useState('CREATE') // 'CREATE' | 'LINK'
    const [errorMsg, setErrorMsg] = useState(null)
    const [successMsg, setSuccessMsg] = useState(null)

    const [form, setForm] = useState({
        ledgerName: account?.tallyLedgerName || account?.busyAccountName || account?.name || '',
        gstin: account?.gstin || '',
        stateName: account?.stateName || '',
        phone: account?.phone || '',
        selectedExisting: '',
    })

    useEffect(() => {
        if (initialFinancials) {
            setStatusData(initialFinancials)
            setLoading(false)
        }
    }, [initialFinancials])

    useEffect(() => {
        setForm(prev => ({
            ...prev,
            ledgerName: prev.ledgerName || account?.tallyLedgerName || account?.busyAccountName || account?.name || '',
            gstin: prev.gstin || account?.gstin || '',
            stateName: prev.stateName || account?.stateName || '',
            phone: prev.phone || account?.phone || '',
        }))
    }, [account?.name, account?.gstin, account?.stateName, account?.phone, account?.tallyLedgerName, account?.busyAccountName])

    const loadStatus = useCallback(async () => {
        if (!accountId) {
            setLoading(false)
            return
        }
        try {
            const res = await (isBusy ? busyAPI : tallyAPI).getAccountFinancials(accountId)
            const data = res?.data || res || {}
            setStatusData(data)
            if (onLedgerStatusChange) onLedgerStatusChange(data)
            if (data.ledgerExists && onLedgerReady) onLedgerReady(data)
        } catch (err) {
            // Keep silent on compact check if ERP isn't active
        } finally {
            setLoading(false)
        }
    }, [accountId, isBusy, onLedgerStatusChange, onLedgerReady])

    useEffect(() => {
        if (!initialFinancials && accountId) {
            loadStatus()
        } else if (initialFinancials && onLedgerStatusChange) {
            onLedgerStatusChange(initialFinancials)
        }
    }, [accountId, initialFinancials, loadStatus, onLedgerStatusChange])

    useEffect(() => {
        const handler = (e) => {
            if (e?.detail?.accountId === accountId) {
                loadStatus()
            }
        }
        window.addEventListener('crm-erp-ledger-updated', handler)
        return () => window.removeEventListener('crm-erp-ledger-updated', handler)
    }, [accountId, loadStatus])

    useEffect(() => {
        if (statusData?.ledgerStatus !== 'QUEUED' || !accountId) return
        const id = setInterval(() => {
            loadStatus()
        }, 2500)
        return () => clearInterval(id)
    }, [statusData?.ledgerStatus, accountId, loadStatus])

    if (!accountId) {
        if (!compact) return null
        return (
            <div className="p-3.5 rounded-xl border text-xs flex items-center gap-2.5"
                style={{ background: T.warningDim, borderColor: T.warning + '40', color: T.warning }}>
                <AppIcon name="warning" className="text-[18px] shrink-0" />
                <span>
                    No Account is linked to this Deal. Attach an Account with a {erpName} party ledger before creating Sales Orders, Challans, or Invoices.
                </span>
            </div>
        )
    }

    if (loading) return null

    const ledgerExists = Boolean(statusData?.ledgerExists)
    const ledgerStatus = statusData?.ledgerStatus || (ledgerExists ? 'LINKED' : 'MISSING')
    const matchedName = isBusy
        ? (statusData?.busyAccountName || account?.busyAccountName || account?.name)
        : (statusData?.tallyLedgerName || account?.tallyLedgerName || account?.name)
    const availableLedgers = Array.isArray(statusData?.availableLedgers) ? statusData.availableLedgers : []

    const notifyUpdated = () => {
        window.dispatchEvent(new CustomEvent('crm-erp-ledger-updated', { detail: { accountId } }))
    }

    const handleCreateOrLink = async (e) => {
        e.preventDefault()
        setSubmitting(true)
        setErrorMsg(null)
        setSuccessMsg(null)
        try {
            if (isBusy) {
                await busyAPI.linkAccountLedger(accountId, {
                    ledgerName: form.ledgerName,
                    gstin: form.gstin,
                    stateName: form.stateName,
                    phone: form.phone,
                })
                setSuccessMsg(`Linked "${form.ledgerName}" to BUSY ERP.`)
            } else if (mode === 'LINK') {
                if (!form.selectedExisting) {
                    setErrorMsg(`Please select an existing ledger from ${erpName} first.`)
                    setSubmitting(false)
                    return
                }
                await tallyAPI.linkAccountLedger(accountId, { ledgerName: form.selectedExisting })
                setSuccessMsg(`Linked account to existing Tally ledger "${form.selectedExisting}".`)
            } else {
                await tallyAPI.createAccountLedger(accountId, {
                    ledgerName: form.ledgerName,
                    parentGroup: 'Sundry Debtors',
                    gstin: form.gstin,
                    stateName: form.stateName,
                    phone: form.phone,
                })
                setSuccessMsg(`Ledger "${form.ledgerName}" queued for creation in TallyPrime! Syncing via TallyBridge...`)
                setShowForm(false)
            }
            await loadStatus()
            notifyUpdated()
        } catch (err) {
            setErrorMsg(err?.response?.data?.message || err?.message || `Failed to create ledger in ${erpName}.`)
        } finally {
            setSubmitting(false)
        }
    }

    if (ledgerExists) {
        if (!compact) return null
        return (
            <div data-testid="erp-ledger-verified-banner"
                className="px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 flex-wrap"
                style={{ background: 'rgba(16,185,129,0.08)', borderColor: 'rgba(16,185,129,0.3)', color: '#059669' }}>
                <div className="flex items-center gap-2 min-w-0">
                    <AppIcon name="verified" className="text-[16px] shrink-0" />
                    <span className="font-bold truncate">
                        {erpName} Ledger Ready: <span className="underline">{matchedName}</span>
                    </span>
                </div>
                {statusData?.gstin && (
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15">
                        GSTIN: {statusData.gstin}
                    </span>
                )}
            </div>
        )
    }

    return (
        <div data-testid="erp-ledger-missing-banner"
            className="rounded-2xl border p-4 flex flex-col gap-3.5"
            style={{ background: 'rgba(245, 158, 11, 0.08)', borderColor: 'rgba(245, 158, 11, 0.35)' }}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: 'rgba(245, 158, 11, 0.18)', color: '#d97706' }}>
                        <AppIcon name={ledgerStatus === 'QUEUED' ? 'sync' : 'account_balance'}
                            className={`text-[19px] ${ledgerStatus === 'QUEUED' ? 'animate-spin' : ''}`} />
                    </div>
                    <div>
                        <h4 className="text-xs font-black uppercase tracking-wider flex items-center gap-2 flex-wrap" style={{ color: '#b45309' }}>
                            <span>
                                {ledgerStatus === 'QUEUED'
                                    ? `Creating Party Ledger in ${erpName}...`
                                    : `No Ledger Found in ${erpName}`}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-700">
                                {ledgerStatus === 'QUEUED' ? 'QUEUED' : 'LEDGER MISSING'}
                            </span>
                        </h4>
                        <p className="text-xs mt-0.5 leading-relaxed" style={{ color: T.textSecondary }}>
                            {ledgerStatus === 'QUEUED'
                                ? `Waiting for desktop bridge to confirm creation of "${form.ledgerName || account?.name}" in ${erpName}.`
                                : `Party "${account?.name || 'this account'}" does not have a synced ledger in ${erpName} yet. Create or link a ledger before issuing Sales Orders, Challans, or Invoices.`}
                        </p>
                        {ledgerStatus === 'FAILED' && statusData?.pendingError && (
                            <p className="text-[11px] font-semibold mt-1" style={{ color: T.error }}>
                                Last Error: {statusData.pendingError}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {compact && ledgerStatus !== 'QUEUED' && (
                        <button type="button"
                            onClick={() => setShowForm(s => !s)}
                            className="px-3.5 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer flex items-center gap-1.5"
                            style={{ background: '#d97706' }}>
                            <AppIcon name="add_business" className="text-[15px]" />
                            {showForm ? 'Hide Form' : (isBusy ? 'Link BUSY Account' : 'Create Ledger in Tally')}
                        </button>
                    )}
                    <button type="button" onClick={loadStatus}
                        className="px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-1"
                        style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                        title={`Re-check ${erpName} ledger status`}>
                        <AppIcon name="refresh" className="text-[14px]" />
                        Re-check
                    </button>
                </div>
            </div>

            {errorMsg && (
                <div className="p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2"
                    style={{ background: T.errorDim, color: T.error }}>
                    <AppIcon name="error" className="text-[16px]" />
                    <span>{errorMsg}</span>
                </div>
            )}
            {successMsg && (
                <div className="p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2"
                    style={{ background: T.successDim, color: T.success }}>
                    <AppIcon name="check_circle" className="text-[16px]" />
                    <span>{successMsg}</span>
                </div>
            )}

            {showForm && ledgerStatus !== 'QUEUED' && (
                <form onSubmit={handleCreateOrLink} className="p-4 rounded-xl border space-y-3"
                    style={{ background: T.surface, borderColor: T.border }}>
                    {!isBusy && availableLedgers.length > 0 && (
                        <div className="flex items-center gap-2 pb-2 border-b" style={{ borderColor: T.borderSubtle }}>
                            <button type="button" onClick={() => setMode('CREATE')}
                                className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer"
                                style={{
                                    background: mode === 'CREATE' ? T.primary : T.surfaceHigh,
                                    color: mode === 'CREATE' ? '#fff' : T.textSecondary,
                                }}>
                                Create New Ledger
                            </button>
                            <button type="button" onClick={() => setMode('LINK')}
                                className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer"
                                style={{
                                    background: mode === 'LINK' ? T.primary : T.surfaceHigh,
                                    color: mode === 'LINK' ? '#fff' : T.textSecondary,
                                }}>
                                Link Existing Tally Ledger ({availableLedgers.length})
                            </button>
                        </div>
                    )}

                    {!isBusy && mode === 'LINK' && availableLedgers.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                            <div className="sm:col-span-2">
                                <label className="block text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                    Select Existing Tally Sundry Debtor Ledger *
                                </label>
                                <SearchableSelect
                                    value={form.selectedExisting}
                                    onChange={val => setForm(f => ({ ...f, selectedExisting: val }))}
                                    options={availableLedgers.map(name => ({ id: name, label: name }))}
                                    placeholder={`-- Choose ledger from ${erpName} --`}
                                    searchPlaceholder={`Search ${availableLedgers.length} Tally ledgers...`}
                                    maxItems={100}
                                    fullWidth
                                    compact
                                />
                            </div>
                            <button type="submit" disabled={submitting || !form.selectedExisting}
                                className="px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                                style={{ background: T.primary }}>
                                {submitting ? 'Linking...' : 'Link Existing Ledger'}
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                        Party Ledger Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={form.ledgerName}
                                        onChange={e => setForm(f => ({ ...f, ledgerName: e.target.value }))}
                                        placeholder="Exact ledger name"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                        GSTIN (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={form.gstin}
                                        onChange={e => setForm(f => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                                        placeholder="Enter 15-digit GSTIN"
                                        maxLength={15}
                                        className="w-full px-3 py-2 rounded-xl border text-xs uppercase outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                        State Name
                                    </label>
                                    <input
                                        type="text"
                                        value={form.stateName}
                                        onChange={e => setForm(f => ({ ...f, stateName: e.target.value }))}
                                        placeholder="Enter state name"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-wider mb-1" style={{ color: T.textMuted }}>
                                        Phone
                                    </label>
                                    <input
                                        type="text"
                                        value={form.phone}
                                        onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                                        placeholder="Contact phone"
                                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                                        style={{ background: T.surfaceRaised, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                            </div>
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <span className="text-[11px]" style={{ color: T.textMuted }}>
                                    Group: <strong>Sundry Debtors</strong> · Bill-by-bill balances enabled
                                </span>
                                <button type="submit" disabled={submitting}
                                    data-testid="erp-create-ledger-submit"
                                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                    style={{ background: T.primary }}>
                                    <AppIcon name="add_business" className="text-[15px]" />
                                    {submitting
                                        ? 'Submitting...'
                                        : (isBusy ? 'Save & Link BUSY Party Ledger' : 'Create Ledger in Tally')}
                                </button>
                            </div>
                        </>
                    )}
                </form>
            )}
        </div>
    )
}
