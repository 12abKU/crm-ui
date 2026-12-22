import api from './index'

export const tallyAPI = {
    getConfig: () => api.get('/api/tally/config'),
    updateConfig: (data) => api.post('/api/tally/config', data),
    getInventory: (params) => api.get('/api/tally/inventory', { params }),
    getGodowns: () => api.get('/api/tally/godowns'),
    getLedgers: () => api.get('/api/tally/ledgers'),
    getAccountFinancials: (accountId) => api.get(`/api/tally/accounts/${accountId}/financials`),
    createAccountLedger: (accountId, data = {}) => api.post(`/api/tally/accounts/${accountId}/create-ledger`, data),
    linkAccountLedger: (accountId, data = {}) => api.post(`/api/tally/accounts/${accountId}/link-ledger`, data),
    getDealSyncStatus: (dealId) => api.get(`/api/tally/deals/${dealId}/sync-status`),
    createSalesOrder: (dealId) => api.post(`/api/tally/deals/${dealId}/sales-order`),
    dispatchDeal: (dealId, data = {}) => api.post(`/api/tally/deals/${dealId}/dispatch`, data),
    invoiceDeal: (dealId, data = {}) => api.post(`/api/tally/deals/${dealId}/invoice`, data),
    retryDealSync: (dealId) => api.post(`/api/tally/deals/${dealId}/retry`),
    getDlqMessages: (params) => api.get('/api/tally/dlq', { params }),
    retryDlqMessage: (id) => api.post(`/api/tally/dlq/${id}/retry`),

    // Line item and quote endpoints
    getDealLineItems: (dealId) => api.get(`/api/deals/${dealId}/items`),
    setDealLineItems: (dealId, items) => api.put(`/api/deals/${dealId}/items`, items),
    getDealQuoteSummary: (dealId) => api.get(`/api/deals/${dealId}/quote-summary`),
    calculateQuote: (data) => api.post('/api/deals/calculate-quote', data),
    approveQuote: (dealId, data = {}) => api.post(`/api/deals/${dealId}/quote/approve`, data),
    reviseQuote: (dealId, data = {}) => api.post(`/api/deals/${dealId}/quote/revise`, data),

    // Per-company Queue Monitor & Discount Policy
    getCompanyQueue: (params) => api.get('/api/tally/queue', { params }),
    cancelQueueJob: (id, reason) => api.post(`/api/tally/queue/${id}/cancel`, { reason }),
    retryAllFailedJobs: () => api.post('/api/tally/queue/retry-all-failed'),
    updateItemDiscountPolicy: (itemId, data) => api.put(`/api/tally/inventory/${itemId}/discount-policy`, data),
    sendBridgeCommand: (command) => api.post('/api/tally/config/command', { command }),
    downloadBridge: () => api.get('/api/tally/download-bridge', { responseType: 'blob' }),
}

export const getConfig = tallyAPI.getConfig
export const updateConfig = tallyAPI.updateConfig
export const getInventory = tallyAPI.getInventory
export const getGodowns = tallyAPI.getGodowns
export const getLedgers = tallyAPI.getLedgers
export const getAccountFinancials = tallyAPI.getAccountFinancials
export const createAccountLedger = tallyAPI.createAccountLedger
export const linkAccountLedger = tallyAPI.linkAccountLedger
export const getDealSyncStatus = tallyAPI.getDealSyncStatus
export const dispatchDeal = tallyAPI.dispatchDeal
export const invoiceDeal = tallyAPI.invoiceDeal
export const retryDealSync = tallyAPI.retryDealSync
export const getDlqMessages = tallyAPI.getDlqMessages
export const retryDlqMessage = tallyAPI.retryDlqMessage
export const getDealLineItems = tallyAPI.getDealLineItems
export const setDealLineItems = tallyAPI.setDealLineItems
export const getDealQuoteSummary = tallyAPI.getDealQuoteSummary
export const calculateQuote = tallyAPI.calculateQuote
export const approveQuote = tallyAPI.approveQuote
export const reviseQuote = tallyAPI.reviseQuote
export const getCompanyQueue = tallyAPI.getCompanyQueue
export const cancelQueueJob = tallyAPI.cancelQueueJob
export const retryAllFailedJobs = tallyAPI.retryAllFailedJobs
export const updateItemDiscountPolicy = tallyAPI.updateItemDiscountPolicy
export const sendBridgeCommand = tallyAPI.sendBridgeCommand
export const downloadBridge = tallyAPI.downloadBridge

export default tallyAPI
