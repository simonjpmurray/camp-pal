import Link from 'next/link'
import { ArrowUpRight, Backpack, MapPin, MessagesSquare, Plus } from 'lucide-react'
import Brand from '@/components/ui/Brand'
import JoinInvite from '@/components/trips/JoinInvite'
import { createClient } from '@/lib/supabase/server'

export default async function LandingPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return <div className="camp-shell">
    <header className="camp-header"><div className="camp-wrap">
      <Brand />
      <nav className="camp-tools home-account" aria-label="Account">
        {(!user || user.is_anonymous) && <>
          <Link href="/login?mode=signin">Sign in</Link>
          <Link className="secondary" href="/login?mode=signup">Create account</Link>
        </>}
        {user && <Link className="trips-link" href="/dashboard">My trips <ArrowUpRight size={16} /></Link>}
      </nav>
    </div></header>
    <main className="camp-wrap camp-home">
      <div className="camp-scene home-scene">
        <div className="scene-copy">
          <div className="eyeline">Group camping made easy</div>
          <h1>Everyone packed.<br /><em>Nothing forgotten.</em></h1>
          <p>One place for your campsite, packing list and crew.</p>
        </div>
      </div>
      <div className="home-actions panel">
        <JoinInvite />
        <div className="host-action">
          <h2>Organising the trip?</h2>
          <Link className="secondary" href="/trips/new"><Plus size={19} />Start a new trip</Link>
        </div>
      </div>
      <section className="features" aria-label="What’s included">
        <div><MapPin /><h2>Meet at camp</h2><p>Get directions, meeting details and local arrival times in one place.</p></div>
        <div><Backpack /><h2>Pack your kit</h2><p>Check off your own gear and see what the group still needs.</p></div>
        <div><MessagesSquare /><h2>Stay in touch</h2><p>Keep plans, last-minute changes and pinned notes in the trip chat.</p></div>
      </section>
    </main>
  </div>
}
