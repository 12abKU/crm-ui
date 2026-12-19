export const timeAgo = (str) => {
    if (!str) return 'No value'
    const date = new Date(str)
    if (isNaN(date)) return str
    const hours = Math.floor((Date.now() - date) / 3600000)
    if (hours < 1) return 'Just now'
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    return days === 1 ? 'Yesterday' : `${days}d ago`
}

export const decodeHtml = (str) => {
    if (!str) return ''
    return str
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
}

export const stripHtml = (str) => {
    if (!str) return ''
    return decodeHtml(
        String(str)
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim()
}

export const formatEmailDate = (str, timestamp) => {
    const ms = typeof timestamp === 'number' && timestamp > 0 ? timestamp : Date.parse(str)
    if (!ms || Number.isNaN(ms)) return str || ''
    const d = new Date(ms)
    const now = new Date()
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
    if (sameDay) {
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    }
    const sameYear = d.getFullYear() === now.getFullYear()
    return d.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        ...(sameYear ? {} : { year: 'numeric' }),
        hour: 'numeric',
        minute: '2-digit',
    })
}

export const formatFileSize = (bytes) => {
    if (!bytes || bytes <= 0) return ''
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const normalizeSubject = (subject) => {
    if (!subject) return ''
    return String(subject)
        .replace(/^((?:re|fwd|fw):\s*)+/i, '')
        .trim()
}

export const getEmailTimestamp = (email) => {
    if (typeof email?.timestamp === 'number' && email.timestamp > 0) return email.timestamp
    const parsed = email?.date ? Date.parse(email.date) : 0
    return Number.isNaN(parsed) ? 0 : parsed
}

export const groupEmailsIntoThreads = (emails = []) => {
    const groups = new Map()
    emails.forEach((email, idx) => {
        const cleanSubj = normalizeSubject(email.subject)
        const key = email.threadId
            ? `thread:${email.threadId}`
            : cleanSubj
                ? `subj:${cleanSubj.toLowerCase()}`
                : `msg:${email.id ?? idx}`

        if (!groups.has(key)) {
            groups.set(key, {
                key,
                subject: cleanSubj || '(No subject)',
                messages: [],
                lastTimestamp: 0,
            })
        }
        const group = groups.get(key)
        if (group.subject === '(No subject)' && cleanSubj) {
            group.subject = cleanSubj
        }
        group.messages.push(email)
        const ts = getEmailTimestamp(email)
        if (ts >= group.lastTimestamp) {
            group.lastTimestamp = ts
        }
    })

    const threads = Array.from(groups.values())
    threads.forEach((thread) => {
        thread.messages.sort((a, b) => getEmailTimestamp(a) - getEmailTimestamp(b))
    })
    threads.sort((a, b) => a.lastTimestamp - b.lastTimestamp)
    return threads
}

export const sanitizeEmailHtml = (html) => {
    if (!html) return ''
    return String(html)
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript:/gi, '')
}

export const splitPlainTextQuote = (text) => {
    if (!text) return { main: '', quoted: '' }
    const lines = String(text).replace(/\r\n/g, '\n').split('\n')
    const quoteIdx = lines.findIndex((line, i) => {
        const trimmed = line.trim()
        if (trimmed.startsWith('>')) return true
        if (/^on .+ wrote:$/i.test(trimmed)) return true
        if (/^-{5,}\s*forwarded message\s*-{5,}$/i.test(trimmed) && i > 0) return true
        return false
    })
    if (quoteIdx <= 0) {
        return { main: text.trim(), quoted: '' }
    }
    const main = lines.slice(0, quoteIdx).join('\n').trim()
    const quoted = lines.slice(quoteIdx).join('\n').trim()
    if (!main) {
        return { main: text.trim(), quoted: '' }
    }
    return { main, quoted }
}
