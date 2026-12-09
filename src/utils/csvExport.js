import api from '../api'

function parseContentDispositionFilename(headerValue, fallback) {
    if (!headerValue) return fallback
    const match = /filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i.exec(headerValue)
    return match?.[1] ? decodeURIComponent(match[1].trim()) : fallback
}

export async function downloadAuthenticatedBlob(endpoint, params = {}, fallbackFilename = 'export.bin', mimeType = 'application/octet-stream') {
    const query = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
        if (Array.isArray(value)) {
            value.forEach(item => {
                if (item != null && item !== '') query.append(key, item)
            })
        } else if (value != null && String(value).trim() !== '') {
            query.set(key, String(value).trim())
        }
    })
    const qs = query.toString()
    const url = qs ? `${endpoint}?${qs}` : endpoint
    const response = await api.get(url, { responseType: 'blob' })
    const filename = parseContentDispositionFilename(response.headers?.['content-disposition'], fallbackFilename)
    const blob = new Blob([response.data], { type: response.headers?.['content-type'] || mimeType })
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.setAttribute('download', filename)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(objectUrl)
    return filename
}

export async function downloadAuthenticatedCsv(endpoint, params = {}, fallbackFilename = 'export.csv') {
    return downloadAuthenticatedBlob(endpoint, params, fallbackFilename, 'text/csv;charset=utf-8;')
}
