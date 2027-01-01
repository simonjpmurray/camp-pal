import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import AppNav from '@/components/ui/AppNav'
import ChatClient from '@/components/chat/ChatClient'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: trip } = await supabase
    .from('trips')
    .select('id, name, creator_id')
    .eq('id', id)
    .single()

  if (!trip) notFound()

  const { data: membership } = await supabase
    .from('trip_members')
    .select('role')
    .eq('trip_id', id)
    .eq('user_id', user.id)
    .single()

  if (!membership) redirect('/dashboard')

  const { data: messages, error: messagesError } = await supabase
    .from('messages')
    .select('*, users(id, name, avatar_url)')
    .eq('trip_id', id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100)

  const { data: pins, error: pinsError } = await supabase.from('messages')
    .select('*, users(id, name, avatar_url)').eq('trip_id', id).eq('pinned', true)
    .order('created_at', { ascending: true })

  const { data: userProfile } = await supabase
    .from('users')
    .select('name, avatar_url')
    .eq('id', user.id)
    .single()

  return (
    <div className="camp-shell flex flex-col h-[100dvh] overflow-hidden" style={{ background: 'var(--background)' }}>
      <AppNav />
      <main className="flex-1 min-w-0 flex flex-col h-[100dvh] overflow-hidden pb-20 md:pb-0">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 sm:px-6 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--hairline)', background: 'var(--canvas-raised)' }}>
          <Link aria-label="Back to trip" href={`/trips/${id}`} className="p-2 rounded-[3px] hover:opacity-70 transition-opacity">
            <ArrowLeft className="w-4 h-4" style={{ color: 'var(--muted-text)' }} />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight" style={{ color: 'var(--ink)' }}>Group chat</h1>
            <p className="kicker">{trip.name}</p>
          </div>
        </div>

        <ChatClient
          initialLoadFailed={!!messagesError || !!pinsError}
          tripId={id}
          currentUserId={user.id}
          currentUser={{ name: userProfile?.name ?? '', avatar_url: userProfile?.avatar_url ?? null }}
          isCreator={trip.creator_id === user.id}
          initialPins={(pins ?? []) as Array<{ id: string; trip_id: string; user_id: string; content: string; pinned: boolean; created_at: string; users: { id: string; name: string; avatar_url: string | null } | null }>}
          initialMessages={(messages ?? []).reverse() as Array<{
            id: string
            trip_id: string
            user_id: string
            content: string
            pinned: boolean
            created_at: string
            users: { id: string; name: string; avatar_url: string | null } | null
          }>}
        />
      </main>
    </div>
  )
}
