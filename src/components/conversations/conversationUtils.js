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

export const formatShortEmailDate = (str, timestamp) => {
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
    return d.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        ...(sameYear ? {} : { year: 'numeric' }),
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
    // Gmail Inbox order: newest thread at top
    threads.sort((a, b) => b.lastTimestamp - a.lastTimestamp)
    return threads
}

export const parseEmailSender = (email) => {
    const rawFrom = (email?.from || '').trim()
    const match = rawFrom.match(/^(.*?)\s*<([^>]+)>$/)
    const parsedName = match ? match[1].replace(/^["']|["']$/g, '').trim() : ''
    const parsedAddr = match ? match[2].trim() : rawFrom
    if (!email?.received) {
        return { name: 'You', address: parsedAddr }
    }
    return { name: parsedName || parsedAddr || 'Contact', address: parsedAddr }
}

const DRIVE_CHIP_SELECTOR = '.gmail_chip, .gmail_drive_chip'

export const sanitizeEmailHtml = (html) => {
    if (!html) return { mainHtml: '', quotedHtml: '' }
    const raw = String(html)
    if (typeof window === 'undefined' || typeof window.DOMParser === 'undefined') {
        return {
            mainHtml: raw.replace(/<script[\s\S]*?<\/script>/gi, ''),
            quotedHtml: '',
        }
    }

    const parser = new window.DOMParser()
    const doc = parser.parseFromString(raw, 'text/html')

    doc.querySelectorAll('script, style, iframe, object, embed, link').forEach((el) => el.remove())

    // Remove event handlers and javascript: links
    doc.querySelectorAll('*').forEach((el) => {
        Array.from(el.attributes).forEach((attr) => {
            const name = attr.name.toLowerCase()
            if (name.startsWith('on')) {
                el.removeAttribute(attr.name)
            } else if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(attr.value)) {
                el.removeAttribute(attr.name)
            }
        })
    })

    // Normalize Gmail Drive / attachment chips and remove oversized white chip boxes
    const chipNodes = new Set(Array.from(doc.querySelectorAll(DRIVE_CHIP_SELECTOR)))
    doc.querySelectorAll('div').forEach((div) => {
        const inlineBg = (div.getAttribute('style') || '').toLowerCase()
        const hasDriveLink = Boolean(div.querySelector('a[href*="drive.google.com"]'))
        const hasDocIcon = Boolean(div.querySelector('img[src*="doclist"], img[src*="docs.google.com"]'))
        if (hasDriveLink && (hasDocIcon || inlineBg.includes('#fff') || inlineBg.includes('white') || inlineBg.includes('f5f5f5') || inlineBg.includes('width:'))) {
            chipNodes.add(div)
        }
    })

    chipNodes.forEach((chip) => {
        const anchor = chip.querySelector('a[href]')
        const label = (chip.textContent || '').replace(/\s+/g, ' ').trim()
        if (anchor && label) {
            const cleanLink = doc.createElement('a')
            cleanLink.setAttribute('href', anchor.getAttribute('href'))
            cleanLink.setAttribute('target', '_blank')
            cleanLink.setAttribute('rel', 'noopener noreferrer')
            cleanLink.setAttribute('class', 'crm-drive-chip')
            cleanLink.textContent = label
            chip.replaceWith(cleanLink)
        } else {
            chip.removeAttribute('style')
            chip.setAttribute('class', 'crm-drive-chip')
        }
    })

    // Hide broken cid: images & 1px tracking pixels; strip light white inline backgrounds on simple wrappers
    doc.querySelectorAll('img').forEach((img) => {
        const src = (img.getAttribute('src') || '').trim()
        const w = Number(img.getAttribute('width') || 0)
        const h = Number(img.getAttribute('height') || 0)
        if (!src || /^cid:/i.test(src) || (w > 0 && w <= 2 && h > 0 && h <= 2)) {
            img.remove()
        } else {
            img.style.maxWidth = '100%'
            img.style.height = 'auto'
        }
    })

    doc.querySelectorAll('[bgcolor], [style]').forEach((el) => {
        if (el.tagName === 'TABLE' || el.tagName === 'TD') return
        const styleAttr = el.getAttribute('style') || ''
        if (/(background(-color)?\s*:\s*(#fff|#ffffff|#f5f5f5|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)))/i.test(styleAttr)) {
            el.style.backgroundColor = 'transparent'
            el.style.background = 'transparent'
        }
    })

    // Extract Gmail quoted reply block so main message stays clean
    let quotedHtml = ''
    const quoteEl = doc.body.querySelector('.gmail_quote, blockquote[type="cite"]')
    if (quoteEl) {
        const quoteClone = quoteEl.cloneNode(true)
        quoteEl.remove()
        const remainingText = (doc.body.textContent || '').trim()
        if (remainingText.length > 0) {
            quotedHtml = quoteClone.outerHTML
        } else {
            doc.body.appendChild(quoteClone)
        }
    }

    return {
        mainHtml: doc.body.innerHTML.trim(),
        quotedHtml,
    }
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
