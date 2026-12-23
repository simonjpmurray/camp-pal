'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient, ensureVisitorSession } from '@/lib/supabase/client'
import { ArrowRight, Users, AlertCircle } from 'lucide-react'
import Link from 'next/link'
import { TripHero, TravelCard } from '@/components/trips/TripBrief'
import Brand from '@/components/ui/Brand'
import JoinInvite from '@/components/trips/JoinInvite'

interface TripInfo {
  id: string
  name: string
  location_name: string
  start_date: string
  end_date: string
  arrival_time: string | null
  departure_time: string | null
  meeting_point: string | null
  memberCount: number
}

interface Props {
  trip: TripInfo | null
  inviteCode: string
}

export default function JoinClient({ trip, inviteCode }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [profileName, setProfileName] = useState('')

  useEffect(() => {
    if (!trip) return
    let active = true
    async function checkProfile() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || !active) return
      const { data } = await supabase.from('users').select('name').eq('id', user.id).maybeSingle()
      if (active) setProfileName(data?.name?.trim() || '')
    }
    checkProfile()
    return () => { active = false }
  }, [supabase, trip])

  async function handleJoin() {
    if (!trip || joining) return
    setJoining(true)
    setError('')

    function fail(message: string) {
      setError(message)
      setJoining(false)
    }

    try {
      const { user, error: sessionError } = await ensureVisitorSession()
      if (sessionError || !user) return fail('Could not start a session. Please try again.')

      // Check the current identity before writing a name, even on a quick submit.
      const { data: profile, error } = await supabase.from('users').select('name').eq('id', user.id).maybeSingle()
      if (error) return fail('Could not check your profile. Please try again.')
      if (!profile?.name?.trim()) {
        setProfileName('')
        if (!name.trim()) return fail('Enter your name to join.')
        const { error } = await supabase.rpc('update_my_profile', { new_name: name.trim() })
        if (error) return fail('Could not save your name. Please try again.')
      }

      const { error: joinError } = await supabase.rpc('join_trip_by_invite', { code: inviteCode })
      if (joinError) return fail('Could not join this trip. Check your invite and try again.')

      // The server resolves the guest's name. Opening the brief needn't wait for push delivery.
      void fetch('/api/push/notify-join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId: trip.id }),
        keepalive: true,
      }).catch(() => {})
      router.push(`/trips/${trip.id}`)
    } catch {
      fail('Could not connect. Please try again.')
    }
  }

  return <div className="camp-shell">
    <header className="camp-header"><div className="camp-wrap">
      <Brand /><Link className="trips-link" href="/dashboard">My trips</Link>
    </div></header>
    <main className="camp-wrap">
      {trip ? <>
        <TripHero trip={trip} invitation />
        <div className="brief-grid">
          <TravelCard trip={trip} />
          <form className="panel accept-invite" onSubmit={event => { event.preventDefault(); handleJoin() }}>
            <h2><Users size={22} />Join the crew</h2>
            <p>{trip.memberCount} already joined · No account needed</p>
            {profileName ? <p>Joining as <strong>{profileName}</strong></p> : <label>Your name
              <input value={name} onChange={e => setName(e.target.value)} autoComplete="given-name" maxLength={80} />
            </label>}
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="primary" disabled={joining}>
              {joining ? 'Joining…' : 'Join the trip'} <ArrowRight size={18} />
            </button>
            <p>Join to see the exact map pin, your packing list and group chat.</p>
            {!profileName && <Link className="account-link" href={'/login?mode=signin&redirectTo=/join/' + encodeURIComponent(inviteCode)}>Already have an account? Sign in</Link>}
          </form>
        </div>
      </> : <section className="panel invalid-invite">
        <AlertCircle /><h1>Invite not found</h1>
        <p>This link may be invalid or expired.</p>
        <JoinInvite />
      </section>}
    </main>
  </div>
}
