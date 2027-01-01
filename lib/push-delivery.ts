import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import webpush from 'web-push'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database'
import { deliverPush } from '@/lib/push-validation'

// Never allow an incoming browser session cookie to override service credentials.
export function pushAdmin() {
  return createServiceClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

type Event = { id: string; kind: 'join' | 'message'; actor: string; trip: string }

export async function dispatchPush(event?: Event) {
  const subject = process.env.VAPID_EMAIL
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!subject || !publicKey || !privateKey) {
    return NextResponse.json({ error: 'Push is unavailable' }, { status: 503 })
  }
  webpush.setVapidDetails(subject, publicKey, privateKey)
  const admin = pushAdmin()
  const { data, error } = await admin.rpc('claim_push_deliveries', {
    p_event_id: event?.id ?? null, p_kind: event?.kind ?? null,
    p_actor_id: event?.actor ?? null, p_trip_id: event?.trip ?? null,
  })
  if (error) return NextResponse.json({ error: 'Could not load notifications' }, { status: 503 })

  const results = await Promise.allSettled(data.map(async row => {
    // Keep chat text and trip identity out of lock screen and queued payloads.
    const message = row.kind === 'message'
    const payload = JSON.stringify({
      title: 'CampFire', body: message ? 'New trip message' : 'Someone joined a trip',
      url: '/dashboard', tag: row.kind,
    })
    const result = await deliverPush(row.subscription, sub =>
      webpush.sendNotification(sub, payload, { timeout: 10000, TTL: 300 }))
    if (result === 'expired') {
      const { error } = await admin.from('push_subscriptions').delete()
        .eq('id', row.subscription_id).eq('user_id', row.recipient_id)
      if (error) throw error
    }
    return result
  }))
  if (results.some(r => r.status === 'rejected')) {
    return NextResponse.json({ error: 'Push delivery failed' }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}

export async function notifyEvent(req: NextRequest, kind: Event['kind']) {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
  if (typeof body?.tripId !== 'string' || !uuid.test(body.tripId) ||
      (kind === 'message' && (typeof body.messageId !== 'string' || !uuid.test(body.messageId)))) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }
  const { data, error } = kind === 'join'
    ? await sb.from('trip_members').select('id').eq('trip_id', body.tripId).eq('user_id', user.id).maybeSingle()
    : await sb.from('messages').select('id').eq('trip_id', body.tripId).eq('user_id', user.id).eq('id', body.messageId).maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not verify event' }, { status: 503 })
  if (!data) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return dispatchPush({ kind, actor: user.id, trip: body.tripId, id: data.id })
}
