import api from './index'

export const getMigrationPresets = () =>
    api.get('/api/migrations/presets').then(r => r.data)

export const uploadMigrationFiles = (sourceCrm, files) => {
    const fd = new FormData()
    fd.append('sourceCrm', sourceCrm || 'GENERIC')
    Array.from(files || []).forEach(f => fd.append('files', f))
    return api.post('/api/migrations/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
}

export const pullFromConnector = (payload) =>
    api.post('/api/migrations/connector/pull', payload).then(r => r.data)

export const dryRunMigration = (jobId, mappingConfig) =>
    api.post(`/api/migrations/${jobId}/dry-run`, mappingConfig).then(r => r.data)

export const startMigration = (jobId, mappingConfig) =>
    api.post(`/api/migrations/${jobId}/start`, mappingConfig).then(r => r.data)

export const listMigrationJobs = () =>
    api.get('/api/migrations').then(r => r.data)

export const getMigrationJob = (jobId) =>
    api.get(`/api/migrations/${jobId}`).then(r => r.data)

export const rollbackMigrationJob = (jobId) =>
    api.post(`/api/migrations/${jobId}/rollback`).then(r => r.data)

export const downloadMigrationErrors = async (jobId) => {
    const res = await api.get(`/api/migrations/${jobId}/errors`, { responseType: 'blob' })
    const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `migration-${jobId}-errors.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
}
