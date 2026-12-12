/**
 * Pure calculation utilities for TallyPrime integration & GST calculations
 * Follows Section 170 CGST Act mathematical round-off rules
 */

export function checkGodownAvailability(item, requestedGodown, requestedQty) {
    if (!item) {
        return {
            availableStock: 0,
            isAvailable: false,
            shortfall: Number(requestedQty) || 0,
        }
    }
    const targetGodown = String(requestedGodown || '').trim().toLowerCase()
    const matchName = (g) => String(g?.godownName || '').trim().toLowerCase() === targetGodown
    const godown = item.godowns?.find(matchName)
        || item.godownBalances?.find(matchName)
    const availableStock = godown ? (godown.balance ?? godown.closingBalance ?? 0) : 0
    const req = Number(requestedQty) || 0
    const isAvailable = availableStock >= req
    const shortfall = Math.max(0, req - availableStock)
    return { availableStock, isAvailable, shortfall }
}

export function computeLineItemAmounts(quantity, unitRate, discountPercent = 0) {
    const qty = Number(quantity) || 0
    const rate = Number(unitRate) || 0
    const discPct = Math.max(0, Math.min(100, Number(discountPercent) || 0))

    const gross = Math.round(qty * rate * 100) / 100
    const discount = Math.round(gross * (discPct / 100) * 100) / 100
    const taxable = Math.round((gross - discount) * 100) / 100

    return { gross, discount, taxable }
}

export function computeGstSplit(sellerGstin, buyerGstin, taxableAmount, gstRate) {
    const sellerState = (sellerGstin && sellerGstin.length >= 2) ? sellerGstin.substring(0, 2) : '00'
    const buyerState = (buyerGstin && buyerGstin.length >= 2) ? buyerGstin.substring(0, 2) : '00'
    const isIntrastate = sellerState === buyerState

    const tax = Number(taxableAmount) || 0
    const rate = Number(gstRate) || 0

    let cgstRate = 0
    let sgstRate = 0
    let igstRate = 0
    let cgstAmount = 0
    let sgstAmount = 0
    let igstAmount = 0

    if (isIntrastate) {
        cgstRate = rate / 2
        sgstRate = rate / 2
        cgstAmount = Math.round((tax * (cgstRate / 100)) * 100) / 100
        sgstAmount = Math.round((tax * (sgstRate / 100)) * 100) / 100
    } else {
        igstRate = rate
        igstAmount = Math.round((tax * (igstRate / 100)) * 100) / 100
    }

    const totalGst = cgstAmount + sgstAmount + igstAmount
    const exactGross = tax + totalGst
    const netPayable = Math.round(exactGross)
    const roundOff = Math.round((netPayable - exactGross) * 100) / 100

    return {
        sellerState,
        buyerState,
        isIntrastate,
        cgstRate,
        sgstRate,
        igstRate,
        cgstAmount,
        sgstAmount,
        igstAmount,
        totalGst,
        exactGross,
        roundOff,
        netPayable,
    }
}

export function computeMixedQuoteSummary(
    sellerGstin,
    buyerGstin,
    lineItems = [],
    sellerStateCode = '',
    buyerStateCode = ''
) {
    const effectiveSeller = (sellerGstin && sellerGstin.length >= 2) ? sellerGstin : (sellerStateCode || '')
    const effectiveBuyer = (buyerGstin && buyerGstin.length >= 2) ? buyerGstin : (buyerStateCode || '')
    const base = computeGstSplit(effectiveSeller, effectiveBuyer, 0, 0)
    let totalGross = 0
    let totalDiscount = 0
    let totalTaxable = 0
    let totalCgst = 0
    let totalSgst = 0
    let totalIgst = 0
    const rates = new Set()

    ;(Array.isArray(lineItems) ? lineItems : []).forEach(item => {
        const qty = Number(item.quantity) || 0
        const rate = Number(item.rate ?? item.unitPrice ?? 0)
        const discPct = Number(item.discountPercent) || 0
        const { gross, discount, taxable } = computeLineItemAmounts(qty, rate, discPct)
        const rawRate = item.taxRate ?? item.gstRate
        const gstRate = (rawRate !== '' && rawRate != null) ? Number(rawRate) : 0
        rates.add(gstRate)

        const split = computeGstSplit(effectiveSeller, effectiveBuyer, taxable, gstRate)
        totalGross += gross
        totalDiscount += discount
        totalTaxable += taxable
        totalCgst += split.cgstAmount
        totalSgst += split.sgstAmount
        totalIgst += split.igstAmount
    })

    const round2 = (n) => Math.round(n * 100) / 100
    const totalGst = round2(totalCgst + totalSgst + totalIgst)
    const exactGross = totalTaxable + totalGst
    const netPayable = Math.round(exactGross)
    const singleRate = rates.size === 1 ? Array.from(rates)[0] : null

    return {
        ...base,
        totalGross: round2(totalGross),
        totalDiscount: round2(totalDiscount),
        totalTaxable: round2(totalTaxable),
        cgstRate: singleRate !== null ? singleRate / 2 : 'Mixed',
        sgstRate: singleRate !== null ? singleRate / 2 : 'Mixed',
        igstRate: singleRate !== null ? singleRate : 'Mixed',
        cgstAmount: round2(totalCgst),
        sgstAmount: round2(totalSgst),
        igstAmount: round2(totalIgst),
        totalGst,
        exactGross,
        roundOff: round2(netPayable - exactGross),
        netPayable,
    }
}

export function getStepperStepStatus(currentStatus, step) {
    const stageOrder = {
        'NONE': 0,
        'QUEUED': 1,
        'SALES_ORDER_CREATED': 2,
        'DISPATCHED': 3,
        'INVOICED': 4,
    }
    const currentLevel = stageOrder[currentStatus] || 0
    const stepLevel = stageOrder[step] || 0

    if (currentLevel > stepLevel) return 'COMPLETED'
    if (currentLevel === stepLevel) {
        if (currentStatus === 'INVOICED') return 'COMPLETED'
        return 'ACTIVE'
    }
    return 'PENDING'
}

export function calculateCreditMetrics(creditLimit, closingBalance) {
    const limit = Number(creditLimit) || 0
    const balance = Number(closingBalance) || 0
    const availableCredit = Math.max(0, limit - balance)
    const utilizationPercent = limit > 0 ? Math.min(100, Math.round((balance / limit) * 100)) : 0
    const isExceeded = balance > limit
    return { limit, balance, availableCredit, utilizationPercent, isExceeded }
}

export function evaluateAgingRisk(aging = {}) {
    if ((aging?.days90Plus || 0) > 0) return 'CRITICAL'
    if ((aging?.days60 || 0) > 0) return 'HIGH'
    if ((aging?.days30 || 0) > 0) return 'MEDIUM'
    return 'LOW'
}

export function validateTallyConfig(config = {}) {
    const errors = []
    if (!config?.tallyCompanyName?.trim()) errors.push('Tally Company Name is required')
    if (!['LOCAL_AGENT', 'CLOUD_SERVER'].includes(config?.syncMode)) errors.push('Invalid sync mode')
    if (config?.syncMode === 'CLOUD_SERVER' && !config?.serverUrl?.startsWith('http')) {
        errors.push('Valid Server URL required for Cloud mode')
    }
    if (!config?.companyGstin || config.companyGstin.length !== 15) {
        errors.push('15-digit GSTIN is required')
    }
    if (!config?.salesLedgerName?.trim()) errors.push('Sales Ledger is required')
    if (!config?.cgstLedgerName?.trim()) errors.push('CGST Ledger is required')
    if (!config?.sgstLedgerName?.trim()) errors.push('SGST Ledger is required')
    if (!config?.igstLedgerName?.trim()) errors.push('IGST Ledger is required')
    return errors
}

export function isTallyConfigPermitted(role) {
    return role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'COMPANY_SUPER_ADMIN'
}


export function formatTallyError(rawError) {
    if (!rawError) return 'Voucher sync failed in Tally';
    let cleaned = String(rawError)
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();

    if (cleaned.includes('SVCurrentCompany') || cleaned.includes('Could not find Company')) {
        const match = cleaned.match(/(?:to |Company )['"]?([^'"<>]+)['"]?/i);
        const comp = match ? match[1].trim() : 'Iinventive Tech';
        return 'Company "' + comp + '" is not opened in TallyPrime. Please open "' + comp + '" in TallyPrime and click "Retry Sync".';
    }
    if (cleaned.includes('Voucher date is missing') || cleaned.includes('retry Split')) {
        return 'Tally date restriction. In Educational Mode, ensure transaction dates fall on 1st/2nd/31st.';
    }
    return cleaned;
}

export default {
    checkGodownAvailability,
    computeLineItemAmounts,
    computeGstSplit,
    getStepperStepStatus,
    calculateCreditMetrics,
    evaluateAgingRisk,
    validateTallyConfig,
    isTallyConfigPermitted,
    formatTallyError,
}
