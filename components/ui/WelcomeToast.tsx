'use client'

import { useEffect, useState } from 'react'
import { Flame } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

export function WelcomeToast() {
  const [visible, setVisible] = useState(false)
  const [exiting, setExiting] = useState(false)
  const [name, setName] = useState('')

  useEffect(() => {
    const supabase = createClient()
    let active = true
    let exit: ReturnType<typeof setTimeout>
    let hide: ReturnType<typeof setTimeout>
    async function greet() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || !active) return
      const { data: profile } = await supabase.from('users').select('name').eq('id', user.id).maybeSingle()
      const displayName = profile?.name?.trim()
      if (!displayName || !active) return
      setName(displayName)
      setVisible(true)
      exit = setTimeout(() => setExiting(true), 3000)
      hide = setTimeout(() => setVisible(false), 3500)
    }
    greet()
    return () => {
      active = false
      clearTimeout(exit)
      clearTimeout(hide)
    }
  }, [])

  if (!visible) return null

  return (
    <div
      className={`fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg border text-sm font-medium transition-opacity duration-500 ${exiting ? 'opacity-0' : 'opacity-100'}`}
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--border)',
        color: 'var(--foreground)',
      }}
    >
      <Flame className="w-4 h-4 shrink-0" style={{ color: 'var(--forest)' }} />
      Welcome back, {name}!
    </div>
  )
}
