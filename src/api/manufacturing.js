import api from './index'

export const manufacturingAPI = {
    // ── Track B: Customer Reorders, Blanket Rate Contracts & Stock ROL/ATP ──
    getOverview: () => api.get('/api/manufacturing/overview').then(r => r.data),
    createRepeatDeal: (payload) => api.post('/api/manufacturing/reorders/create-deal', payload).then(r => r.data),
    checkAtp: (accountId, items) =>
        api.post('/api/manufacturing/atp-check', { accountId: accountId || null, items }, { suppressErrorToast: true }).then(r => r.data),
    updateStockPolicy: (provider, itemId, payload) =>
        api.put(`/api/manufacturing/inventory/${provider}/${itemId}/policy`, payload).then(r => r.data),
    listBlanketContracts: (accountId) =>
        api.get('/api/manufacturing/blanket-contracts', { params: accountId ? { accountId } : {} }).then(r => r.data),
    createBlanketContract: (payload) => api.post('/api/manufacturing/blanket-contracts', payload).then(r => r.data),
    updateBlanketContract: (id, payload) => api.put(`/api/manufacturing/blanket-contracts/${id}`, payload).then(r => r.data),
    releaseBlanketOrder: (id, releaseQty) =>
        api.post(`/api/manufacturing/blanket-contracts/${id}/release`, { releaseQty }).then(r => r.data),
    ingestInvoices: (provider, rows) =>
        api.post('/api/manufacturing/invoices/ingest', rows, { params: provider ? { provider } : {} }).then(r => r.data),

    // ── Track A: Multi-Sampling, Zero-Value Sample Challan & PDI QC Gate ──
    listSamples: (params = {}) => api.get('/api/samples', { params }).then(r => r.data),
    createSample: (payload) => api.post('/api/samples', payload).then(r => r.data),
    updateSample: (id, payload) => api.put(`/api/samples/${id}`, payload).then(r => r.data),
    dispatchSampleChallan: (id) => api.post(`/api/samples/${id}/challan`).then(r => r.data),
    convertSampleToDeal: (id, payload = {}) => api.post(`/api/samples/${id}/convert-to-deal`, payload).then(r => r.data),
    updateDealPdiQc: (dealId, payload) => api.post(`/api/samples/deals/${dealId}/pdi-qc`, payload).then(r => r.data),
}

export default manufacturingAPI
