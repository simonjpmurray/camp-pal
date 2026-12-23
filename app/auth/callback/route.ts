import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { accountDestination, accountUrl } from '@/lib/account'
import { protectGuest } from '@/lib/guest-access'
import type { Database } from '@/types/database'

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const code = searchParams.get('code')
  const destination = accountDestination(searchParams.get('redirectTo'))
  const password = searchParams.get('password') === '1'
  // Keep the browser on the cookie origin even behind a reverse proxy.
  const redirect = (location: string) => new NextResponse(null, {
    status: 303, headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })
  const failure = () => redirect(accountUrl(password ? 'forgot' : 'signin', destination) + '&error=confirmation')
  if (!code) return failure()

  // Stage the new cookies on the success response only. A stale recovery or
  // OAuth link must never replace a guest who has since joined a trip.
  const response = redirect(password ? accountUrl('password', destination) : destination)
  const client = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: changes => changes.forEach(({ name, value, options }) => response.cookies.set(name, value, options)),
    } },
  )
  const { data: { user }, error } = await client.auth.getUser()
  if (error && error.name !== 'AuthSessionMissingError') return failure()
  const keepId = await protectGuest(client, user)
  const flowId = searchParams.get('sb_flow_id')
  const result = await client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
  if (result.error || !result.data.user || (keepId && result.data.user.id !== user?.id)) return failure()
  return response
}
