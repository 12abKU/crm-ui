import api from '../api'

export const fetchForecastReport = (params = {}) =>
    api.get('/api/forecast', { params }).then(r => r.data)

export const fetchRevenueTargets = (params = {}) =>
    api.get('/api/forecast/targets', { params }).then(r => r.data)

export const saveRevenueTarget = (payload) =>
    api.put('/api/forecast/targets', payload).then(r => r.data)

export const distributeRevenueTargets = (payload) =>
    api.post('/api/forecast/targets/distribute', payload).then(r => r.data)

export const deleteRevenueTarget = (id) =>
    api.delete(`/api/forecast/targets/${id}`).then(r => r.data)

export async function downloadForecastPdf(params = {}) {
    const res = await api.get('/api/forecast/export/pdf', {
        params,
        responseType: 'blob',
    })
    const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
    const a = document.createElement('a')
    a.href = url
    const fy = params.fiscalYear || 'current'
    const mode = (params.viewMode || 'quarterly').toLowerCase()
    a.download = `forecast-report-${fy}-${mode}.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
}
