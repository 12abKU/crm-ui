import api from './index'

export const platformBridgesAPI = {
    getFleet: (params = {}) =>
        api.get('/api/platform/bridges', { params }).then(r => r.data),
    getSummary: () =>
        api.get('/api/platform/bridges', { params: { size: 0 } }).then(r => r.data),
    getDiagnostics: (provider, companyId) =>
        api.get(`/api/platform/bridges/${encodeURIComponent(provider)}/${companyId}/diagnostics`).then(r => r.data),
    sendCommand: (provider, companyId, command) =>
        api.post(`/api/platform/bridges/${encodeURIComponent(provider)}/${companyId}/command`, { command }).then(r => r.data),
    triggerOtaAll: (provider = null) =>
        api.post('/api/platform/bridges/ota-all', provider && provider !== 'ALL' ? { provider } : {}).then(r => r.data),
    retryFailed: (provider, companyId) =>
        api.post(`/api/platform/bridges/${encodeURIComponent(provider)}/${companyId}/retry-failed`).then(r => r.data),
}

export default platformBridgesAPI
