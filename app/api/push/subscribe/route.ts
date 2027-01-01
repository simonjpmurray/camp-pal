import { pushAdmin } from '@/lib/push-delivery'
import { NextResponse, type NextRequest } from 'next/server'
import { validPushSubscription } from '@/lib/push-validation'
import { createClient } from '@/lib/supabase/server'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const subscription = await req.json().catch(() => null)
  if (!validPushSubscription(subscription)) return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })

  const { error } = await pushAdmin().from('push_subscriptions').upsert({
    user_id: user.id,
    subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
    created_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' })

  if (error) return NextResponse.json({ error: 'Could not save subscription' }, { status: 503 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (typeof body?.endpoint !== 'string') return NextResponse.json({ error: 'Endpoint required' }, { status: 400 })
  const { error } = await pushAdmin().from('push_subscriptions').delete().eq('user_id', user.id).eq('endpoint', body.endpoint)

  if (error) return NextResponse.json({ error: 'Could not save subscription' }, { status: 503 })
  return NextResponse.json({ ok: true })
}
