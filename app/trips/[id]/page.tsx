import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import AppNav from '@/components/ui/AppNav'
import TripMap from '@/components/map/TripMap'
import WeatherWidget from '@/components/trips/WeatherWidget'
import InviteButton from '@/components/trips/InviteButton'
import MemberList from '@/components/trips/MemberList'
import { TravelCard, TripHero } from '@/components/trips/TripBrief'
import { ArrowRight, Backpack, ChevronRight, CloudSun, MessageCircle, NotebookPen, Pencil, Users, UsersRound } from 'lucide-react'
import { getAppUrl } from '@/lib/get-app-url'
import { guestKit, groupCoverage } from '@/lib/packing-progress'
import { categoryIcon } from '@/components/packing/category-icons'

export default async function TripDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: trip }, { data: membership }] = await Promise.all([
    supabase.from('trips').select('*').eq('id', id).single(),
    supabase.from('trip_members').select('role').eq('trip_id', id).eq('user_id', user.id).single(),
  ])
  if (!trip) notFound()
  if (!membership) redirect('/dashboard')
  const isCreator = membership.role === 'creator'

  const [crew, kit, assignments, origin] = await Promise.all([
    supabase.from('trip_members').select('role, joined_at, users(id, name, avatar_url)').eq('trip_id', id),
    supabase.from('packing_items').select('id, name, category, weather_highlight, priority_override, item_type, quantity').eq('trip_id', id),
    supabase.from('item_claims').select('item_id, user_id, confirmed, quantity_claimed').eq('trip_id', id),
    getAppUrl(),
  ])
  const members = crew.data?.filter(m => m.users != null) ?? []
  const items = kit.data ?? []
  const claims = assignments.data ?? []
  const { needed, shared, packed, total } = guestKit(items, claims, user.id)
  const group = items.filter(i => i.item_type !== 'personal')
  const covered = group.filter(i => groupCoverage(i.quantity, claims.filter(c => c.item_id === i.id)).covered).length
  const packingError = kit.error || assignments.error
  const path = '/trips/' + id
  const packing = path + '/packing'

  return (
    <div className="camp-shell">
      <AppNav />
      <main className="camp-wrap overview">
        <TripHero trip={trip} />
        {isCreator && <Link className="edit-link" href={path + '/edit'}><Pencil size={15} /> Edit trip</Link>}
        <div className="brief-grid">
          <TravelCard trip={trip} />
          <div className="panel map-panel">
            <TripMap lat={trip.lat} lng={trip.lng} locationName={trip.location_name} />
          </div>
          <section className="panel kit-preview">
            <h2><Backpack />What to bring</h2>
            {packingError ? <p role="alert">Couldn’t load your kit. <a href={path}>Retry</a></p> : <>
              <div className="kit-count">
                <span>{needed.length ? needed.length + ' left to pack' : total ? 'All personal items packed' : 'No personal items yet'}</span>
                {total > 0 && <span>{packed} / {total} packed</span>}
              </div>
              {total > 0 && <progress aria-label="Personal items packed" value={packed} max={total} />}
              <ul>
                {shared.slice(0, 2).map(item =>
                  <li key={item.id}><UsersRound />{item.name} × {item.quantity}<span>For the crew</span></li>)}
                {needed.slice(0, Math.max(2, 4 - shared.length)).map(item => {
                  const Icon = categoryIcon(item.category)
                  const essential = (item.priority_override ?? item.weather_highlight) === 'red'
                  return <li key={item.id}><Icon />{item.name}{item.quantity > 1 && !/\(x\d+\)/.test(item.name) && ' × ' + item.quantity}
                    <span className={essential ? 'priority' : undefined}>{essential ? 'Essential' : item.category}</span>
                  </li>
                })}
              </ul>
              {shared.length > 2 && <p>+ {shared.length - 2} more shared items on your list</p>}
            </>}
            <Link href={packing} className="secondary">Open my packing list <ArrowRight size={18} /></Link>
          </section>
        </div>
        <div className="trip-extras">
          <div className="space-y-5">
            {trip.description && <section className="panel">
              <h2><NotebookPen />Trip notes</h2>
              <p className="whitespace-pre-wrap">{trip.description}</p>
            </section>}
            <section className="panel">
              <h2><CloudSun />Weather forecast</h2>
              <WeatherWidget tripId={id} />
            </section>
          </div>
          <section className="panel crew-panel">
            <div className="crew-heading">
              <h2><Users />Crew {crew.error ? '' : '· ' + members.length}</h2>
              <Link href={path + '/chat'}><MessageCircle size={16}/> Group chat</Link>
            </div>
            {crew.error ? <p role="alert">Couldn’t load the crew. <a href={path}>Retry</a></p>
              : <MemberList members={members} currentUserId={user.id} tripId={id} isCreator={isCreator} />}
            {!packingError && <Link href={packing + '?kit=group'} className="group-link">
              Group kit · {covered} of {group.length} covered <ChevronRight size={17} />
            </Link>}
            <h3>Invite your crew</h3>
            <InviteButton inviteUrl={origin + '/join/' + trip.invite_code} />
          </section>
        </div>
      </main>
    </div>
  )
}
