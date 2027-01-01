export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null

  // In development the SW's cache-first strategy serves stale JS chunks
  // (Turbopack reuses chunk URLs across rebuilds), which surfaces as confusing
  // "my fix isn't taking effect" bugs. Skip registration in dev, and proactively
  // unregister any worker + clear caches left over from a prod build or an
  // earlier dev session so the page self-heals on the next load.
  if (process.env.NODE_ENV !== 'production') {
    try {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map(r => r.unregister()))
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map(k => caches.delete(k)))
      }
    } catch { /* best-effort cleanup */ }
    return null
  }

  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    return await navigator.serviceWorker.ready
  } catch (err) {
    console.error('SW registration failed', err)
    return null
  }
}

export async function subscribeToPush(registration: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!vapidKey) return null

  try {
    const sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    })
    return sub
  } catch {
    return null
  }
}

export async function savePushSubscription(sub: PushSubscription) {
  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  })
  if (!response.ok) throw new Error('Could not save notification settings. Please retry.')
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const view = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i++) view[i] = rawData.charCodeAt(i)
  return view
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  const result = await Notification.requestPermission()
  return result === 'granted'
}

export async function revokeDevicePush() {
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager?.getSubscription()
  if (!sub) return
  const response = await fetch('/api/push/subscribe', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  })
  if (!response.ok) throw new Error('Could not disable notifications. Please retry sign out.')
  if (!await sub.unsubscribe()) throw new Error('Could not unsubscribe this device. Please retry sign out.')
  const notifications = await reg?.getNotifications?.() ?? []
  notifications.forEach(n => n.close())
}

// Serialize setup and logout across tabs sharing a browser push subscription.
export function withPushLock(action: () => Promise<void>) {
  return navigator.locks ? navigator.locks.request('campfire-push', action) : action()
}
