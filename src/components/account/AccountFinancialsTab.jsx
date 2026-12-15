import React, { useCallback, useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import tallyAPI from '../../api/tally'
import busyAPI from '../../api/busy'
import {
    calculateCreditMetrics,
    evaluateAgingRisk,
} from '../../utils/tallyGstUtils'
import { T } from '../../constants/theme'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'
import ErpAccountLedgerBanner from '../deals/ErpAccountLedgerBanner'

/**
 * AccountFinancialsTab
 * 360-degree Financial Overview synced from TallyPrime:
 * - Credit Limit, Closing Balance, Available Credit
 * - Visual Utilization Bar & Credit Exceeded Alert
 * - 5-Tier Overdue Aging Breakdown (0-30, 31-60, 61-90, 91-120, >120 days)
 * - Aging Risk Badge (LOW, MEDIUM, HIGH, CRITICAL)
 * - Tally Ledger Metadata & GST Registration
 * 
 * Styled with CRM Central Theme (T) to adapt seamlessly to both Light and Dark modes.
 */
export default function AccountFinancialsTab({ accountId, account, provider = 'TALLY_PRIME' }) {
    const isBusy = String(provider || '').toUpperCase() === 'BUSY_ERP'
    const erpName = isBusy ? 'BUSY ERP' : 'TallyPrime'
    const role = useSelector(state => state.auth?.role)
    const entitlements = useSelector(state => state.auth?.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const [financials, setFinancials] = useState(null)
    const [loading, setLoading] = useState(true)
    const [errorMsg, setErrorMsg] = useState(null)

    const fetchFinancials = useCallback(async () => {
        if (!accountId || !erpUnlocked) {
            setLoading(false)
            return
        }
        setLoading(true)
        setErrorMsg(null)
        try {
            const res = await (isBusy ? busyAPI : tallyAPI).getAccountFinancials(accountId)
            const data = res?.data || res || {}
            setFinancials(data)
        } catch (err) {
            console.error('Failed to load account financials:', err)
            if (err?.response?.status === 404) {
                setErrorMsg(`No ${erpName} ledger linked to this account yet.`)
            } else if (err?.response?.status === 403) {
                setErrorMsg('Access denied: You do not have permission to view financials for this company.')
            } else {
                setErrorMsg(err?.response?.data?.message || err?.message || 'Failed to fetch financial data.')
            }
        } finally {
            setLoading(false)
        }
    }, [accountId, erpUnlocked, isBusy, erpName])

    useEffect(() => {
        fetchFinancials()
    }, [fetchFinancials])

    // Derive metrics using our pure calculation utility
    const creditLimit = Number(financials?.creditLimit ?? account?.creditLimit ?? 0)
    const closingBalance = Number(financials?.closingBalance ?? financials?.outstandingBalance ?? account?.closingBalance ?? 0)
    const aging = financials?.aging || {
        current: 0,
        days30: 0,
        days60: 0,
        days90: 0,
        days90Plus: 0,
    }

    const metrics = calculateCreditMetrics(creditLimit, closingBalance)
    const riskLevel = evaluateAgingRisk(aging)

    const getRiskBadgeStyle = (risk) => {
        switch (risk) {
            case 'CRITICAL':
                return { bg: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: 'rgba(239, 68, 68, 0.4)' }
            case 'HIGH':
                return { bg: 'rgba(234, 88, 12, 0.15)', color: '#ea580c', border: 'rgba(234, 88, 12, 0.4)' }
            case 'MEDIUM':
                return { bg: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: 'rgba(245, 158, 11, 0.4)' }
            case 'LOW':
            default:
                return { bg: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: 'rgba(16, 185, 129, 0.4)' }
        }
    }

    const riskStyle = getRiskBadgeStyle(riskLevel)

    // Utilization bar color
    let barColor = '#10b981'
    if (metrics.utilizationPercent > 80 || metrics.isExceeded) {
        barColor = '#ef4444'
    } else if (metrics.utilizationPercent > 50) {
        barColor = '#f59e0b'
    }

    if (!erpUnlocked) {
        return (
            <div className="p-8 rounded-2xl border text-center flex flex-col items-center gap-3" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: T.warningDim, color: T.warning }}>
                    <AppIcon name="lock" className="text-[24px]" />
                </div>
                <h4 className="text-sm font-black" style={{ color: T.textPrimary }}>Accounting & ERP Financials Locked</h4>
                <p className="text-xs max-w-md" style={{ color: T.textMuted }}>
                    Upgrade your subscription to inspect live credit limits, overdue aging, and TallyPrime / BUSY ledger balances.
                </p>
                <button
                    type="button"
                    onClick={() => {
                        const meta = resolveFeatureMeta(entitlements, 'erpSync', 'Accounting & ERP Bridge')
                        triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })
                    }}
                    className="px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer"
                    style={{ background: T.primary }}
                >
                    Upgrade Plan in Billing
                </button>
            </div>
        )
    }

    if (loading) {
        return (
            <div className="p-8 text-center text-xs" style={{ color: T.textMuted }}>
                <AppIcon name="sync" className="text-[24px] animate-spin block mb-2" style={{ color: T.primary }} />
                Loading {erpName} credit and aging financials...
            </div>
        )
    }

    // Do NOT show fake ₹0 financials when no ledger exists in Tally / BUSY
    if (financials && financials.ledgerExists === false) {
        return (
            <ErpAccountLedgerBanner
                accountId={accountId}
                account={account}
                provider={provider}
                initialFinancials={financials}
                onLedgerReady={setFinancials}
            />
        )
    }

    const syncedLedgerName = isBusy
        ? (financials?.busyAccountName || account?.busyAccountName || account?.name)
        : (financials?.tallyLedgerName || account?.tallyLedgerName || account?.name)
    const syncedAt = isBusy ? financials?.lastBusySyncAt : financials?.lastTallySyncAt

    return (
        <div className="flex flex-col gap-5">
            {/* Ledger Verified Banner */}
            <div className="px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 flex-wrap"
                style={{ background: 'rgba(16,185,129,0.08)', borderColor: 'rgba(16,185,129,0.28)', color: '#059669' }}>
                <div className="flex items-center gap-2">
                    <AppIcon name="verified" className="text-[16px]" />
                    <span className="font-bold">{erpName} Ledger Connected: {syncedLedgerName}</span>
                </div>
                {syncedAt && (
                    <span className="text-[10px] font-semibold opacity-80">
                        Last Synced: {new Date(syncedAt).toLocaleString()}
                    </span>
                )}
            </div>
            {/* Limit Exceeded Alert */}
            {metrics.isExceeded && (
                <div
                    data-testid="account-credit-exceeded-alert"
                    className="p-4 rounded-xl border flex items-center gap-3"
                    style={{ background: T.errorDim, borderColor: T.error + '40', color: T.error }}
                >
                    <AppIcon name="warning" className="text-[24px] shrink-0" style={{ color: T.error }} />
                    <div>
                        <p className="text-xs font-black uppercase tracking-wider">Credit Limit Exceeded</p>
                        <p className="text-xs mt-0.5">
                            Outstanding balance of ₹{closingBalance.toLocaleString('en-IN')} exceeds the approved limit of ₹{creditLimit.toLocaleString('en-IN')} by ₹{(closingBalance - creditLimit).toLocaleString('en-IN')}. New orders require credit approval.
                        </p>
                    </div>
                </div>
            )}

            {errorMsg && (
                <div className="p-4 rounded-xl border text-xs flex items-center gap-2" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle, color: T.textSecondary }}>
                    <AppIcon name="info" className="text-[18px]" style={{ color: T.textMuted }} />
                    <span>{errorMsg}</span>
                </div>
            )}

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Credit Limit */}
                <div className="p-4 rounded-2xl border shadow-sm flex flex-col justify-between" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Credit Limit</span>
                        <AppIcon name="credit_card" className="text-[18px]" style={{ color: T.primary }} />
                    </div>
                    <p data-testid="account-credit-limit" className="text-xl font-black mt-2" style={{ color: T.textPrimary }}>
                        ₹{metrics.limit.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                        Allowed Terms: {financials?.creditDays ?? 30} Days
                    </p>
                </div>

                {/* Total Outstanding */}
                <div className="p-4 rounded-2xl border shadow-sm flex flex-col justify-between" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Total Outstanding</span>
                        <AppIcon name="account_balance_wallet" className="text-[18px]" style={{ color: '#8b5cf6' }} />
                    </div>
                    <p data-testid="account-closing-balance" className="text-xl font-black mt-2" style={{ color: T.textPrimary }}>
                        ₹{metrics.balance.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                        Overdue Bills: {financials?.overdueBillsCount ?? 0}
                    </p>
                </div>

                {/* Available Credit */}
                <div className="p-4 rounded-2xl border shadow-sm flex flex-col justify-between" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Available Credit</span>
                        <AppIcon name="verified_user" className="text-[18px]" style={{ color: '#10b981' }} />
                    </div>
                    <p data-testid="account-available-credit" className="text-xl font-black mt-2" style={{ color: '#10b981' }}>
                        ₹{metrics.availableCredit.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                        Unreserved Purchasing Power
                    </p>
                </div>

                {/* Aging Risk Badge */}
                <div className="p-4 rounded-2xl border shadow-sm flex flex-col justify-between" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.textMuted }}>Credit Risk Rating</span>
                        <AppIcon name="shield" className="text-[18px]" style={{ color: '#f59e0b' }} />
                    </div>
                    <div className="mt-2">
                        <span
                            data-testid="account-aging-risk-badge"
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider border"
                            style={{
                                background: riskStyle.bg,
                                color: riskStyle.color,
                                borderColor: riskStyle.border,
                            }}
                        >
                            {riskLevel} RISK
                        </span>
                    </div>
                    <p className="text-[10px] mt-1" style={{ color: T.textMuted }}>
                        Based on 5-tier overdue aging
                    </p>
                </div>
            </div>

            {/* Credit Utilization Progress Bar */}
            <div className="p-5 rounded-2xl border shadow-sm flex flex-col gap-2" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex items-center justify-between text-xs">
                    <span className="font-bold" style={{ color: T.textSecondary }}>Credit Line Utilization</span>
                    <span className="font-black" style={{ color: barColor }}>
                        {metrics.utilizationPercent}% {metrics.isExceeded ? '(LIMIT EXCEEDED)' : 'utilized'}
                    </span>
                </div>
                <div className="w-full h-3 rounded-full overflow-hidden relative" style={{ background: T.surfaceHigh }}>
                    <div
                        data-testid="account-credit-utilization-bar"
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                            width: `${Math.min(100, metrics.utilizationPercent)}%`,
                            backgroundColor: barColor,
                        }}
                    />
                </div>
            </div>

            {/* 5-Tier Overdue Aging Grid */}
            <div className="p-5 rounded-2xl border shadow-sm flex flex-col gap-4" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-2" style={{ color: T.textPrimary }}>
                        <AppIcon name="schedule" className="text-[16px]" style={{ color: T.textMuted }} />
                        5-Tier Overdue Bill Aging Breakdown
                    </h4>
                    <span className="text-[11px]" style={{ color: T.textMuted }}>Values in INR (₹)</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                    {/* Current (0-30 Days) */}
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>Current (0-30d)</p>
                        <p data-testid="aging-current" className="text-sm font-black mt-1" style={{ color: T.textPrimary }}>
                            ₹{Number(aging.current || 0).toLocaleString('en-IN')}
                        </p>
                    </div>

                    {/* 31-60 Days */}
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>31-60 Days</p>
                        <p data-testid="aging-days-30" className="text-sm font-black mt-1" style={{ color: T.textPrimary }}>
                            ₹{Number(aging.days30 || 0).toLocaleString('en-IN')}
                        </p>
                    </div>

                    {/* 61-90 Days */}
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>61-90 Days</p>
                        <p data-testid="aging-days-60" className="text-sm font-black mt-1" style={{ color: '#f59e0b' }}>
                            ₹{Number(aging.days60 || 0).toLocaleString('en-IN')}
                        </p>
                    </div>

                    {/* 91-120 Days */}
                    <div className="p-3.5 rounded-xl border" style={{ background: T.surfaceRaised, borderColor: T.borderSubtle }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: T.textMuted }}>91-120 Days</p>
                        <p data-testid="aging-days-90" className="text-sm font-black mt-1" style={{ color: '#ea580c' }}>
                            ₹{Number(aging.days90 || 0).toLocaleString('en-IN')}
                        </p>
                    </div>

                    {/* >120 Days (90+ Days) */}
                    <div className="p-3.5 rounded-xl border col-span-2 sm:col-span-1" style={{ background: 'rgba(239, 68, 68, 0.12)', borderColor: 'rgba(239, 68, 68, 0.35)' }}>
                        <p className="text-[10px] font-bold uppercase" style={{ color: '#ef4444' }}>&gt;120 Days</p>
                        <p data-testid="aging-days-90-plus" className="text-sm font-black mt-1" style={{ color: '#ef4444' }}>
                            ₹{Number(aging.days90Plus || 0).toLocaleString('en-IN')}
                        </p>
                    </div>
                </div>
            </div>

            {/* Tally Master Metadata Footer */}
            <div className="p-4 rounded-xl border text-xs grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3" style={{ background: T.surfaceHigh, borderColor: T.borderSubtle }}>
                <div>
                    <span className="text-[10px] font-bold uppercase block" style={{ color: T.textMuted }}>{isBusy ? 'BUSY Account Name' : 'Tally Ledger Name'}</span>
                    <span className="font-semibold" style={{ color: T.textPrimary }}>{syncedLedgerName || 'Linked Ledger'}</span>
                </div>
                <div>
                    <span className="text-[10px] font-bold uppercase block" style={{ color: T.textMuted }}>GSTIN</span>
                    <span className="font-mono font-semibold" style={{ color: T.textPrimary }}>{financials?.gstin || account?.gstin || 'Unregistered'}</span>
                </div>
                <div>
                    <span className="text-[10px] font-bold uppercase block" style={{ color: T.textMuted }}>State Jurisdiction</span>
                    <span className="font-semibold" style={{ color: T.textPrimary }}>{financials?.stateName ? `${financials.stateName} (${financials.stateCode})` : (account?.stateCode || 'Not specified')}</span>
                </div>
                <div>
                    <span className="text-[10px] font-bold uppercase block" style={{ color: T.textMuted }}>Last Synced</span>
                    <span className="font-semibold" style={{ color: T.textPrimary }}>{syncedAt ? new Date(syncedAt).toLocaleString() : 'Automated Sync Active'}</span>
                </div>
            </div>
        </div>
    )
}
