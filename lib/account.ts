export type AccountMode = 'signin' | 'signup' | 'forgot' | 'password'

export function canOrganise(user: { is_anonymous?: boolean } | null) {
  return user?.is_anonymous === false
}

export function accountMode(mode: string | undefined, guest: boolean): AccountMode {
  if (mode === 'signin' || mode === 'forgot' || mode === 'password' || mode === 'signup') return mode
  return guest ? 'signup' : 'signin'
}

// Only return to places that can start a CampFire account flow.
export function accountDestination(path?: string | null) {
  return path && /^\/(?:trips\/(?:new|[\da-f-]{36})|join\/[\w-]{1,128}|profile)$/.test(path)
    ? path : '/dashboard'
}

export function accountUrl(mode: AccountMode, destination: string) {
  return '/login?' + new URLSearchParams({ mode, redirectTo: accountDestination(destination) })
}

export function callbackUrl(origin: string, destination: string, setPassword = false) {
  const url = new URL('/auth/callback', origin)
  url.searchParams.set('redirectTo', accountDestination(destination))
  if (setPassword) url.searchParams.set('password', '1')
  return url.href
}
