'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowRight, Eye, EyeOff, MailCheck, ShieldCheck } from 'lucide-react'
import { accountUrl, callbackUrl, type AccountMode } from '@/lib/account'
import { protectGuest } from '@/lib/guest-access'
import { createClient } from '@/lib/supabase/client'
import GoogleButton from './GoogleButton'

interface Props {
  mode: AccountMode
  destination: string
  userId?: string
  guest: boolean
  protectedGuest: boolean
  name: string
  google: boolean
  invalid: boolean
}

const titles = {
  signup: 'Create account', signin: 'Welcome back', forgot: 'Reset password', password: 'Set your password',
}
const labels = {
  signup: 'Create account', signin: 'Sign in', forgot: 'Send reset link', password: 'Save password',
}

export default function AccountForm({ mode, destination, userId, guest, protectedGuest, name, google, invalid }: Props) {
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const signup = mode === 'signup'
  const upgrade = signup && guest
  const signingIn = mode === 'signin'
  const organising = destination === '/trips/new'
  const url = (target: AccountMode) => accountUrl(target, destination)

  async function submit(form: FormData | null) {
    if (busy) return
    setBusy(true)
    setError('')
    const client = createClient()
    const auth = client.auth
    try {
      const current = await auth.getUser()
      const user = current.data.user
      if ((current.error && current.error.name !== 'AuthSessionMissingError') ||
          user?.id !== userId || !!user?.is_anonymous !== guest) {
        return setError('Your session changed. Reload this page before continuing.')
      }
      if (!upgrade && await protectGuest(client, user)) {
        return setError('Save your guest trips first. Reload this page to continue.')
      }
      const callback = (password = false) => callbackUrl(window.location.origin, destination, password)
      if (!form) {
        const credentials = { provider: 'google' as const, options: { redirectTo: callback() } }
        const { error } = upgrade ? await auth.linkIdentity(credentials) : await auth.signInWithOAuth(credentials)
        if (error) setError('Couldn’t connect Google. Try email instead.')
        return
      }

      const email = String(form.get('email') ?? '').trim()
      const password = String(form.get('password') ?? '')
      const fullName = String(form.get('name') ?? '').trim()
      if (signup && !fullName) return setError('Enter your display name.')
      if (mode === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: callback(true) })
        if (error) return setError(error.message)
      } else if (mode === 'password') {
        if (!user || guest) return setError('Request a new email link to continue.')
        const { error } = await auth.updateUser({ password })
        if (error) return setError(error.message)
        return window.location.replace(destination)
      } else if (signingIn) {
        const { error } = await auth.signInWithPassword({ email, password })
        if (error) return setError(error.message)
        return window.location.replace(destination)
      } else if (upgrade) {
        // Do not call signUp for a guest. Link to the existing UUID and set
        // the password only after Supabase has verified the email address.
        if (fullName !== name) {
          const { error } = await client.rpc('update_my_profile', { new_name: fullName })
          if (error) return setError('Couldn’t save your name. Please try again.')
        }
        const { data, error } = await auth.updateUser({ email }, { emailRedirectTo: callback(true) })
        if (error) return setError(error.code === 'email_exists'
          ? 'That email already has an account. Use another address to keep your guest trips.' : error.message)
        if (data.user?.is_anonymous === false) {
          const { error } = await auth.refreshSession()
          if (error) return setError('Check your email or request a password reset to finish.')
          return window.location.replace(url('password'))
        }
      } else {
        const { data, error } = await auth.signUp({
          email, password, options: { data: { full_name: fullName }, emailRedirectTo: callback() },
        })
        if (error) return setError(error.message)
        if (data.session) return window.location.replace(destination)
      }
      setSent(email)
    } catch {
      setError('Couldn’t reach CampFire. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  // A phone may open a verification link in a different browser. The original
  // guest can still finish here once Auth confirms this same user's address.
  async function finishUpgrade() {
    setBusy(true)
    setError('')
    try {
      const auth = createClient().auth
      const { data: { user } } = await auth.getUser()
      if (user?.id !== userId || user?.is_anonymous !== false || !user.email_confirmed_at) {
        return setError('We couldn’t verify your email yet. Open the latest link, then try again.')
      }
      const { data, error } = await auth.refreshSession()
      if (error || data.user?.id !== userId) return setError('Couldn’t refresh your account. Try again.')
      window.location.replace(url('password'))
    } finally {
      setBusy(false)
    }
  }

  if (invalid) return <>
    <h1>Link unavailable</h1>
    <p>This link may have expired or opened in another browser. Open the latest email on the device and browser where you started.</p>
    <Link className="primary" href={url(protectedGuest ? 'signup' : 'forgot')}>
      {protectedGuest ? 'Save my guest trips' : 'Request a password reset'}
    </Link>
    <Link className="account-link" href={url('signin')}>Back to sign in</Link>
  </>

  if (protectedGuest && !upgrade) return <>
    <ShieldCheck className="account-icon" />
    <h1>Keep your guest trips</h1>
    <p>Signing in to a different account would disconnect your trips and packing progress. Save them with a new email address first.</p>
    <Link className="primary" href={url('signup')}>Create account <ArrowRight size={18} /></Link>
    <Link className="account-link" href="/dashboard">Continue as a guest</Link>
  </>

  if (sent) return <>
    <MailCheck className="account-icon" />
    <h1>Check your email</h1>
    <p role="status">{mode === 'forgot' ? 'If an account exists, a reset link is on its way to ' : 'Look for a confirmation link at '}<strong>{sent}</strong>.</p>
    <p>Open the link in this browser {upgrade || mode === 'forgot' ? 'to set your password' : 'to finish signing up'}.{upgrade && ' Your trips and packing progress will stay with you.'}</p>
    {error && <p role="alert">{error}</p>}
    {upgrade && <button className="primary" disabled={busy} onClick={finishUpgrade}>I’ve confirmed my email</button>}
    <button className="secondary" disabled={busy} onClick={() => { setSent(''); setError('') }}>Try another email</button>
    <Link className="account-link" href={guest ? '/dashboard' : url('signin')}>{guest ? 'My trips' : 'Back to sign in'}</Link>
  </>

  const description = {
    signin: organising ? 'Sign in to start planning your new trip.' : 'Sign in to your trips, packing lists and crew.',
    signup: organising ? 'Organisers need an account to start a trip. Guests can still join with just an invite.'
      : 'Plan a trip and take your packing list with you on any device.',
    forgot: 'Enter your email and we’ll send you a link to choose a new password.',
    password: 'Choose a password to sign in to CampFire on any device.',
  }

  return <>
    <h1>{titles[mode]}</h1>
    <p>{description[mode]}</p>
    {upgrade && <div className="account-note"><ShieldCheck size={20} />Your guest trips and packing progress stay with you.</div>}
    <form onSubmit={event => {
      event.preventDefault()
      void submit(new FormData(event.currentTarget))
    }}>
      {signup && <label>Display name
        <input name="name" defaultValue={name} placeholder="What your crew calls you" autoComplete="nickname" maxLength={80} required />
      </label>}
      {mode !== 'password' && <label>Email
        <input name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
      </label>}
      {!upgrade && mode !== 'forgot' && <div>
        <div className="password-label">
          <label htmlFor="account-password">{mode === 'password' ? 'New password' : 'Password'}</label>
          {signingIn && <Link className="account-link" href={url('forgot')}>Forgot password?</Link>}
        </div>
        <div className="password-field">
          <input id="account-password" name="password" type={visible ? 'text' : 'password'}
            autoComplete={signingIn ? 'current-password' : 'new-password'}
            minLength={signingIn ? 1 : 8} placeholder={signingIn ? 'Your password' : 'At least 8 characters'} required />
          <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
      </div>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Please wait…' : upgrade ? 'Verify email' : labels[mode]} <ArrowRight size={18} />
      </button>
    </form>
    {google && (signup || signingIn) && !busy &&
      <GoogleButton onClick={() => void submit(null)} label={upgrade ? 'Connect Google' : 'Continue with Google'} />}
    {protectedGuest && upgrade ? <Link className="account-link" href="/dashboard">Continue as a guest</Link>
      : mode !== 'password' && <p className="account-switch">
      {signup ? 'Already have an account? ' : signingIn ? 'New to CampFire? ' : ''}
      <Link className="account-link" href={url(signingIn ? 'signup' : 'signin')}>
        {signingIn ? 'Create account' : signup ? 'Sign in' : 'Back to sign in'}
      </Link>
    </p>}
  </>
}
