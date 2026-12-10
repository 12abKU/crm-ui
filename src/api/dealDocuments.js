import api from './index'

export const dealDocumentsAPI = {
    getPdfBlob: (dealId, docType, { download = false, regenerate = false } = {}) =>
        api.get(`/api/deals/${dealId}/documents/erp/${docType}/pdf`, {
            params: { download, regenerate },
            responseType: 'blob',
        }),
    getChannels: (dealId) => api.get(`/api/deals/${dealId}/documents/erp/channels`),
    sendDocument: (dealId, docType, payload) =>
        api.post(`/api/deals/${dealId}/documents/erp/${docType}/send`, payload),
}

export default dealDocumentsAPI
