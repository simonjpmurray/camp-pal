'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Link2 } from 'lucide-react'
import { inviteCode } from '@/lib/trip-brief'

export default function JoinInvite() {
  const [error, setError] = useState(false)
  const router = useRouter()
  return <form className="join-form" onSubmit={event => {
    event.preventDefault()
    const code = inviteCode(String(new FormData(event.currentTarget).get('invite')))
    if (!code) { setError(true); return }
    router.push('/join/' + encodeURIComponent(code))
  }}>
    <label htmlFor="invite-link">Join a trip</label>
    <div>
      <Link2 aria-hidden size={19} />
      <input id="invite-link" name="invite" type="text" autoCapitalize="none" spellCheck={false}
        aria-invalid={error} aria-describedby="invite-help" placeholder="Paste invite link or code"
        onChange={() => setError(false)} />
      <button type="submit" className="primary">Join <ArrowRight size={17} /></button>
    </div>
    <p id="invite-help" role={error ? 'alert' : undefined}>{error
      ? 'Enter a CampFire invite link or code from your organiser.'
      : 'Ask your organiser for the link from their trip overview.'}</p>
  </form>
}
