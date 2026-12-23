'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'

// Only joining a trip starts a guest session. A background anonymous sign-in on
// /login could overwrite a just-confirmed email or password recovery session.
export function OfflineIdentity() {
  useEffect(() => {
    const { data: { subscription } } = createClient().auth.onAuthStateChange((_event, session) => {
      if (session?.user) localStorage.setItem('campfire:offline:identity', session.user.id)
      else localStorage.removeItem('campfire:offline:identity')
    })
    return () => subscription.unsubscribe()
  }, [])
  return null
}
