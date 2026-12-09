export function parseJwtPayload(token) {
  if (!token || typeof token !== 'string') return null
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    while (base64.length % 4) {
      base64 += '='
    }
    return JSON.parse(atob(base64))
  } catch {
    return null
  }
}

export function getTokenSessionId(token) {
  return parseJwtPayload(token)?.sid || null
}

export function isImpersonatedToken(token) {
  const imp = parseJwtPayload(token)?.impersonated
  return imp === true || imp === 'true'
}
