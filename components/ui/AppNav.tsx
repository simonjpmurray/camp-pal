'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { CircleUserRound, ExternalLink, LogOut, Mail, Moon, Plus, Sun, Tent, User } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { revokeDevicePush, withPushLock } from '@/lib/push'
import Brand from './Brand'
import NotificationBell from './NotificationBell'
import TripNav from '@/components/trips/TripNav'

export default function AppNav() {
  const [logoutError, setLogoutError] = useState('')
  const pathname = usePathname()
  const tripId = pathname.match(/^\/trips\/([0-9a-f-]{36})(?:\/|$)/i)?.[1]
  const router = useRouter()
  const menu = useRef<HTMLDetailsElement>(null)
  const [anonymous, setAnonymous] = useState<boolean | undefined>(undefined)

  useEffect(() => {
    const { data: { subscription } } = createClient().auth.onAuthStateChange((_event, session) => {
      setAnonymous(session?.user.is_anonymous)
    })
    function close(e: Event) {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false
    }
    document.addEventListener('pointerdown', close)
    return () => { subscription.unsubscribe(); document.removeEventListener('pointerdown', close) }
  }, [])

  function toggleTheme() {
    const dark = document.documentElement.classList.toggle('dark')
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }

  return <header className="camp-header">
    <div className="camp-wrap">
      <Brand href="/dashboard" />
      {tripId && <TripNav tripId={tripId} pathname={pathname} />}
      {logoutError && <p role="alert">{logoutError}</p>}
      <div className="camp-tools">
        <Link className="trips-link" href="/dashboard"><Tent size={18} /> Trips</Link>
        <NotificationBell />
        <details ref={menu} className="account-menu" onKeyDown={e => {
          if (e.key === 'Escape' && menu.current) {
            menu.current.open = false
            menu.current.querySelector('summary')?.focus()
          }
        }}>
          <summary aria-label="Account and settings"><CircleUserRound size={23} /></summary>
          <div>
            <Link href="/profile"><User />Profile</Link>
            <Link href="/trips/new"><Plus />New trip</Link>
            <button type="button" onClick={toggleTheme}><Sun className="light-toggle" /><Moon className="dark-toggle" />Switch theme</button>
            <a href="https://www.decathlon.co.uk/" target="_blank" rel="noopener noreferrer"><ExternalLink />Decathlon</a>
            <a href="https://www.alltrails.com/" target="_blank" rel="noopener noreferrer"><ExternalLink />AllTrails</a>
            {anonymous === false ? <button onClick={async () => {
              const auth = createClient().auth
              const { data: { user } } = await auth.getUser()
              if (user?.is_anonymous !== false) return router.refresh()
              try {
                await withPushLock(async () => {
                  await revokeDevicePush()
                  const { error } = await auth.signOut({ scope: 'local' })
                  if (error) throw error
                })
              } catch { setLogoutError('Sign out failed. Please retry to safely disconnect notifications.'); return }
              router.push('/')
              router.refresh()
            }}><LogOut />Sign out</button> : <Link href="/login?mode=signup"><Mail />Create account</Link>}
          </div>
        </details>
      </div>
    </div>
  </header>
}
