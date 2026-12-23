import { CalendarDays, Clock3, MapPin, Navigation, Sunrise, Sunset } from 'lucide-react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { Database } from '@/types/database'

type Trip = Database['public']['Tables']['trips']['Row']
type Brief = Pick<Trip, 'location_name' | 'meeting_point' | 'arrival_time' | 'departure_time' | 'start_date' | 'end_date'>

export function TripHero({ trip, invitation = false }: {
  trip: Pick<Trip, 'name' | 'start_date' | 'end_date'>
  invitation?: boolean
}) {
  const start = parseISO(trip.start_date)
  const end = parseISO(trip.end_date)
  const nights = differenceInCalendarDays(end, start)
  const days = differenceInCalendarDays(start, new Date())
  const sameYear = start.getFullYear() === end.getFullYear()
  const countdown = days > 1 ? days + ' days to go' : days === 1 ? 'Tomorrow' :
    days === 0 ? 'Starts today' : days + nights >= 0 ? 'In progress' : 'Completed'
  return <div className="camp-scene trip-scene">
    <div className="scene-copy">
      <div className="eyeline">{invitation ? 'You’re invited' : countdown}</div>
      <h1>{trip.name}</h1>
      <p><CalendarDays size={17} />{nights ? format(start, sameYear ? 'd MMM' : 'd MMM yyyy') + ' – ' : ''}{format(end, 'd MMM yyyy')}
        {nights > 0 && <span>· {nights} {nights === 1 ? 'night' : 'nights'}</span>}</p>
    </div>
  </div>
}

export function TravelCard({ trip, children }: {trip: Brief & Partial<Pick<Trip, 'lat' | 'lng'>>; children?: React.ReactNode}) {
  const destination = trip.lat != null && trip.lng != null ? trip.lat + ',' + trip.lng : trip.location_name
  const directions = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination)
  return <section className="panel travel-card" aria-label="Where and when">
    <div className="place">
      <MapPin className="place-icon" aria-hidden />
      <div>
        <h2>{trip.location_name}</h2>
        <p>{trip.meeting_point || 'Meeting point to be confirmed'}</p>
      </div>
      <a className="primary" href={directions} target="_blank" rel="noopener noreferrer">
        <Navigation size={17} />Open in Maps
      </a>
    </div>
    <div className="timing">
      {[
        { title: 'Arrival', day: trip.start_date, time: trip.arrival_time, icon: Sunrise },
        { title: 'Departure', day: trip.end_date, time: trip.departure_time, icon: Sunset },
      ].map(({ title, day, time, icon: Icon }) =>
        <div key={title}>
          <div className="eyeline"><Icon size={17} />{title}</div>
          {time ? <strong>{time.slice(0, 5)}</strong> : <strong className="unknown">To be confirmed</strong>}
          <span>{format(parseISO(day), 'EEE, d MMM')}</span>
        </div>
      )}
    </div>
    <p className="local-time"><Clock3 size={14} />Times are local to the campsite</p>
    {children}
  </section>
}
