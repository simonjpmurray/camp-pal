import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import Brand from '@/components/ui/Brand'
import { accountDestination, accountMode, canOrganise } from '@/lib/account'
import { createClient } from '@/lib/supabase/server'
import { protectGuest } from '@/lib/guest-access'
import AccountForm from './AccountForm'

async function googleEnabled() {
  try {
    const result = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1/settings', {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 300 },
    })
    return result.ok && (await result.json()).external?.google === true
  } catch {
    return false
  }
}

export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ mode?: string; signup?: string; redirectTo?: string; error?: string }>
}) {
  const params = await searchParams
  const destination = accountDestination(params.redirectTo)
  const client = await createClient()
  const { data: { user }, error } = await client.auth.getUser()
  const guest = !!user?.is_anonymous
  const mode = accountMode(params.signup === 'true' ? 'signup' : params.mode, guest)
  if (canOrganise(user) && mode !== 'password' && !params.error) redirect(destination)

  const [protectedGuest, profile, google] = await Promise.all([
    protectGuest(client, user),
    guest && user ? client.from('users').select('name').eq('id', user.id).maybeSingle() : null,
    mode === 'signin' || mode === 'signup' ? googleEnabled() : false,
  ])
  const unavailable = error && error.name !== 'AuthSessionMissingError'
  const invalid = !!params.error || (mode === 'password' && !canOrganise(user))
  return <div className="camp-shell account-screen">
    <header className="camp-header"><div className="camp-wrap">
      <Brand />
      <Link href={user ? '/dashboard' : '/'} className="back-link">
        <ArrowLeft size={17} />{user ? 'My trips' : 'Home'}
      </Link>
    </div></header>
    <main>
      <div className="panel account-panel">
        <div className="camp-scene account-scene" aria-hidden="true">
          <p>One crew.<br /><em>Every adventure.</em></p>
        </div>
        <section className="account-content">
          {unavailable ? <>
            <h1>Can’t check your account</h1>
            <p role="alert">Check your connection and reload this page. Your trips are still saved.</p>
          </> : <AccountForm key={[mode, user?.id, destination, invalid].join(':')}
            mode={mode} destination={destination} userId={user?.id} guest={guest}
            protectedGuest={protectedGuest} name={profile?.data?.name || ''}
            google={google} invalid={invalid} />}
        </section>
      </div>
    </main>
  </div>
}
