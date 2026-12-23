import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

// Recheck at submission in case another tab has joined a trip since page load.
// Reading either table can fail. In that case preserve the session.
export async function protectGuest(client: SupabaseClient<Database>, user: User | null) {
  if (!user?.is_anonymous) return false
  const [memberships, owned] = await Promise.all([
    client.from('trip_members').select('trip_id').eq('user_id', user.id).limit(1),
    client.from('trips').select('id').eq('creator_id', user.id).limit(1),
  ])
  return !!(memberships.error || owned.error || memberships.data?.length || owned.data?.length)
}
