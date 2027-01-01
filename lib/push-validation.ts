type Device = { endpoint: string; keys: { p256dh: string; auth: string } }

export function validPushSubscription(value: unknown): value is Device {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  if (typeof v.endpoint !== 'string' || v.endpoint.length > 2048) return false
  try {
    const u = new URL(v.endpoint)
    if (u.href !== v.endpoint || u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false
    const providers = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']
    if (!providers.includes(u.hostname) && !/^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname)) return false
  } catch { return false }
  if (!v.keys || typeof v.keys !== 'object') return false
  const k = v.keys as Record<string, unknown>
  return typeof k.p256dh === 'string' && /^B[A-Za-z0-9_-]{86}=?$/.test(k.p256dh) &&
    typeof k.auth === 'string' && /^[A-Za-z0-9_-]{22}(?:==)?$/.test(k.auth)
}

// Validate even legacy DB rows. web-push uses https.request, which does not
// follow redirects. Never retry a redirect Location or accept send options from JSON.
export async function deliverPush(value: unknown, send: (device: Device) => Promise<unknown>) {
  if (!validPushSubscription(value)) return 'invalid'
  try {
    await send({ endpoint: value.endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } })
    return 'sent'
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error &&
        (error.statusCode === 404 || error.statusCode === 410)) return 'expired'
    throw error
  }
}
