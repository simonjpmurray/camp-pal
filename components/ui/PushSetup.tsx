'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { withPushLock, registerServiceWorker, subscribeToPush, savePushSubscription, requestNotificationPermission } from '@/lib/push'
import { createClient } from '@/lib/supabase/client'
import { Bell, X } from 'lucide-react'

export default function PushSetup({ open }: { open: boolean }) {
  const [error, setError] = useState('')
  const pathname = usePathname()
  const [subscribed, setSubscribed] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    // Register the SW (or, in dev, tear down any stale one) first — must run
    // regardless of whether the push banner was previously dismissed.
    void registerServiceWorker()
    let timer: ReturnType<typeof setTimeout>
    const { data: { subscription } } = createClient().auth.onAuthStateChange((_event, session) => {
      clearTimeout(timer)
      setSubscribed(false)
      setError('')
      if (session && 'Notification' in window && Notification.permission === 'granted') {
        timer = setTimeout(() => {
          void setupPush().catch(() => setError('Could not enable notifications. Please retry.'))
        }, 0)
      }
    })
    return () => { clearTimeout(timer); subscription.unsubscribe() }
  }, [])

  async function setupPush() {
    await withPushLock(async () => {
      const { data: { user } } = await createClient().auth.getUser()
      if (!user) return
      const reg = await registerServiceWorker()
      if (!reg) throw new Error('Service worker unavailable')
      const sub = await subscribeToPush(reg)
      if (!sub) throw new Error('Push subscription unavailable')
      await savePushSubscription(sub)
      setSubscribed(true)
      setError('')
    })
  }

  async function handleEnable() {
    const granted = await requestNotificationPermission()
    if (granted) {
      try { await setupPush(); setError('') } catch { setError('Could not enable notifications. Please retry.') }
    } else {
      dismiss()
    }
  }

  function dismiss() {
    localStorage.setItem('push-setup-dismissed', '1')
    setDismissed(true)
  }

  if (!open || typeof Notification === 'undefined' || (Notification.permission !== 'default' && !error) ||
    (!error && localStorage.getItem('push-setup-dismissed')) || !/^\/trips\/[0-9a-f-]{36}(?:\/|$)/i.test(pathname) || dismissed || subscribed) return null

  return (
    <div className="fixed bottom-24 md:bottom-6 inset-x-4 md:left-auto md:right-6 md:max-w-sm z-50 animate-in slide-in-from-bottom-2">
      <div className="bg-white rounded-2xl border border-stone-100 shadow-xl p-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: '#fbe9d8' }}>
            <Bell className="w-5 h-5" style={{ color: 'var(--forest)' }} />
          </div>
          <div className="flex-1 min-w-0">
            {error && <p role="alert">{error}</p>}
            <p className="text-sm font-semibold text-stone-800">Stay in the loop</p>
            <p className="text-xs text-stone-500 mt-0.5">
              Get notified when your crew joins, claims items, or sends messages.
            </p>
            <div className="flex gap-2 mt-3">
              <button
                onClick={handleEnable}
                className="text-xs font-medium px-3 py-1.5 rounded-lg text-white"
                style={{ background: 'var(--forest)' }}
              >
                Enable
              </button>
              <button
                onClick={dismiss}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50"
              >
                Not now
              </button>
            </div>
          </div>
          <button aria-label="Dismiss notification prompt" onClick={dismiss} className="p-1 text-stone-400 hover:text-stone-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
