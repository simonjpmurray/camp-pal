'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { track } from '@vercel/analytics/react'
import { createClient, ensureVisitorSession } from '@/lib/supabase/client'

/**
 * Signs the visitor in anonymously on first load if they have no session.
 * This is what makes the app friction-free: no login wall, every visitor gets
 * a real Supabase user (with an `is_anonymous` JWT claim) so all the existing
 * RLS policies keyed on `auth.uid()` keep working.
 *
 * After a successful sign-in we `router.refresh()` so server components that ran
 * before the cookie existed (e.g. a deep-link straight to /dashboard) re-render
 * with the new session instead of bouncing to /login.
 *
 * If this fails silently the whole app looks broken with no explanation — the
 * usual cause is forgetting to enable Authentication → Providers → Anonymous
 * Sign-ins in the Supabase dashboard — so surface the error to the console.
 */
export function AnonymousAuth() {
  const router = useRouter()

  useEffect(() => {
    const supabase = createClient()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) localStorage.setItem('campfire:offline:identity', session.user.id)
      else localStorage.removeItem('campfire:offline:identity')
    })
    let active = true
    ensureVisitorSession().then(({ created, error }) => {
      if (!active) return
      if (error) {
        console.error('[CampFire] Could not start a visitor session.', error.message)
      } else if (created) {
        track('anon_session_created')
        router.refresh()
      }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [router])

  return null
}
