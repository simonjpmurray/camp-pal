import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database'

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

// A double tap on Join should only start one guest session.
// Share only the pending request so a later sign-out or account switch is respected.
async function startSession() {
  const { auth } = createClient()
  const { data: { session }, error } = await auth.getSession()
  if (error || session) return { user: session?.user, created: false, error }
  const result = await auth.signInAnonymously()
  return { user: result.data.user, created: !!result.data.user, error: result.error }
}

let pending: ReturnType<typeof startSession> | undefined

export function ensureVisitorSession() {
  pending ??= startSession().finally(() => { pending = undefined })
  return pending
}
