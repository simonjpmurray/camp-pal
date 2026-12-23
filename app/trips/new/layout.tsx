import { redirect } from 'next/navigation'
import { accountUrl, canOrganise } from '@/lib/account'
import { createClient } from '@/lib/supabase/server'

export default async function OrganiserLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!canOrganise(user)) redirect(accountUrl('signup', '/trips/new'))
  return children
}
