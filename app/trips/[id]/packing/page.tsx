import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import AppNav from '@/components/ui/AppNav'
import PackingListClient from '@/components/packing/PackingListClient'
import { tripNightCount } from '@/lib/trip-packing'
import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'

export default async function PackingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kit?: string }> }) {
  const { id } = await params
  const initialGroup = (await searchParams).kit === 'group'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: trip } = await supabase
    .from('trips')
    .select('id, name, creator_id, start_date, end_date, arrival_time, departure_time, meeting_point, location_name, lat, lng')
    .eq('id', id)
    .single()

  if (!trip) notFound()

  const nightCount = tripNightCount(trip.start_date, trip.end_date)

  const { data: membership } = await supabase
    .from('trip_members')
    .select('role')
    .eq('trip_id', id)
    .eq('user_id', user.id)
    .single()

  if (!membership) redirect('/dashboard')

  const [inventory, assignments, crew] = await Promise.all([
    supabase.from('packing_items').select('*').eq('trip_id', id).order('category').order('name'),
    supabase.from('item_claims').select('*, users(id, name, avatar_url)').eq('trip_id', id),
    supabase.from('trip_members').select('users(id, name, avatar_url)').eq('trip_id', id),
  ])
  const members = crew.data
  const memberProfiles = (members ?? [])
    .map(m => m.users)
    .filter((u): u is NonNullable<typeof u> => u != null)

  return (
    <div className="camp-shell" style={{ background: 'var(--background)' }}>
      <AppNav />
      <main className="camp-wrap pack-page">
        <Link className="back-link" href={'/trips/' + id}><ArrowLeft size={16} />{trip.name}</Link>
        <h1>Packing list</h1>
        {inventory.error || assignments.error || crew.error
          ? <p role="alert">Couldn’t load your packing list. <a className="underline" href={'/trips/' + id + '/packing'}>Retry</a></p>
          : <PackingListClient
              key={initialGroup ? 'group' : 'individual'}
              initialGroup={initialGroup}
              tripId={id}
              offlineTrip={trip}
              currentUserId={user.id}
              isCreator={trip.creator_id === user.id}
              initialItems={inventory.data ?? []}
              initialClaims={assignments.data ?? []}
              members={memberProfiles}
              nightCount={nightCount}
            />}
      </main>
    </div>
  )
}
