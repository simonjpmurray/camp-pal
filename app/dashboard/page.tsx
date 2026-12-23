import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import AppNav from '@/components/ui/AppNav'
import { WelcomeToast } from '@/components/ui/WelcomeToast'
import JoinInvite from '@/components/trips/JoinInvite'
import { format, differenceInCalendarDays, parseISO } from 'date-fns'
import { MapPin, Calendar, Users, Plus, ChevronRight } from 'lucide-react'

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?mode=signin')
  const userId = user.id

  const { data: memberships, error: membershipError } = await supabase
    .from('trip_members')
    .select('trip_id, role')
    .eq('user_id', userId)

  const tripIds = memberships?.map(m => m.trip_id) ?? []

  let trips: Array<{
    id: string
    name: string
    location_name: string
    start_date: string
    end_date: string
    creator_id: string
    trip_members: Array<{ user_id: string }>
  }> = []

  let tripError = false
  if (tripIds.length > 0) {
    const { data, error } = await supabase
      .from('trips')
      .select('id, name, location_name, start_date, end_date, creator_id, trip_members(user_id)')
      .in('id', tripIds)
      .order('start_date', { ascending: true })
    trips = data ?? []
    tripError = !!error
  }

  const now = new Date()
  const todayStr = format(now, 'yyyy-MM-dd')
  const upcoming = trips.filter(t => t.start_date > todayStr)
  const past = trips.filter(t => t.end_date < todayStr)
  const active = trips.filter(t => t.start_date <= todayStr && t.end_date >= todayStr)

  function TripCard({ trip }: { trip: typeof trips[0] }) {
    const end = parseISO(trip.end_date)
    const start = parseISO(trip.start_date)
    const daysUntil = differenceInCalendarDays(start, now)
    const isCreator = trip.creator_id === userId
    const memberCount = trip.trip_members?.length ?? 0

    return (
      <Link href={'/trips/' + trip.id} className="trip-tile panel">
        <div className="camp-scene">
          <div className="scene-copy">
            <div className="eyeline">{daysUntil > 0 ? daysUntil === 1 ? 'Tomorrow' : daysUntil + ' days to go' : trip.end_date >= todayStr ? 'Active now' : 'Completed'}</div>
            <h3>{trip.name}</h3>
          </div>
        </div>
        <div className="tile-info">
          <span><MapPin size={17} />{trip.location_name}</span>
          <span><Calendar size={17} />{format(start, 'd MMM yyyy')} – {format(end, 'd MMM yyyy')}</span>
          <span><Users size={17} />{memberCount} crew {isCreator && ' · Organiser'}<ChevronRight size={19} className="ml-auto" /></span>
        </div>
      </Link>
    )
  }

  return (
    <div className="camp-shell">
      <AppNav />
      <WelcomeToast />
      <main className="camp-wrap dashboard">
        <div className="page-title"><h1>Your trips</h1>
          <Link className="secondary" href="/trips/new"><Plus size={18} />New trip</Link>
        </div>
        <div className="panel dashboard-join"><JoinInvite /></div>
        {(membershipError || tripError) && <p role="alert">Could not load trips. <a className="underline" href="/dashboard">Retry</a></p>}
        {user.is_anonymous && <aside className="guest-save">
          <div><strong>Keep your trips on every device</strong>
            <p>Your guest access is saved in this browser. Create an account to keep your trips and packing progress.</p>
          </div>
          <Link className="secondary" href="/login?mode=signup">Create account</Link>
        </aside>}
        {!membershipError && !tripError && trips.length === 0 &&
          <div className="camp-scene empty-trips"><div className="scene-copy">
            <h2>No trips yet</h2><p>Open an invite above or start a trip for your crew.</p>
          </div></div>}
        {active.length > 0 && (
          <section className="mb-8">
            <h2 className="eyeline mb-3">Active now</h2>
            <div className="grid sm:grid-cols-2 gap-5">
              {active.map(t => <TripCard key={t.id} trip={t} />)}
            </div>
          </section>
        )}

        {upcoming.length > 0 && (
          <section className="mb-8">
            <h2 className="eyeline mb-3">Upcoming</h2>
            <div className="grid sm:grid-cols-2 gap-5">
              {upcoming.map(t => <TripCard key={t.id} trip={t} />)}
            </div>
          </section>
        )}

        {past.length > 0 && (
          <section>
            <h2 className="eyeline mb-3">Past</h2>
            <div className="grid sm:grid-cols-2 gap-5 opacity-60">
              {past.map(t => <TripCard key={t.id} trip={t} />)}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
