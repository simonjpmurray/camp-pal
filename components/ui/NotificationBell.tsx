'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import PushSetup from './PushSetup'
import { Bell, Check } from 'lucide-react'
import Link from 'next/link'
import { formatDistanceToNow } from 'date-fns'
import type { Notification } from '@/types/database'

export default function NotificationBell() {
  const supabase = createClient()
  const supabaseRef = useRef(supabase)
  const [open, setOpen] = useState(false)
  const [rows, setNotifications] = useState<Notification[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const notifications = rows.filter(row => row.user_id === userId)
  const [error, setError] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const { data: { subscription } } = supabaseRef.current.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!userId) return
    const sb = supabaseRef.current
    let cancelled = false

    let version = 0
    async function load() {
      const current = ++version
      const { data, error } = await sb
        .from('notifications')
        .select('*')
        .eq('user_id', userId!)
        .order('created_at', { ascending: false })
        .limit(20)
      if (cancelled || current !== version) return
      setError(error ? 'Could not load notifications. Reopen to retry.' : '')
      if (data) setNotifications(data)
    }
    load()

    // Avoid reusing a channel while a previous page is still unmounting.
    const channelName = `notifications:${userId}:${Math.random().toString(36).slice(2)}`
    const channel = sb
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        load
      )
      .subscribe(status => { if (status === 'SUBSCRIBED') void load() })
    return () => { cancelled = true; sb.removeChannel(channel) }
  }, [userId, open])

  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  const unreadCount = notifications.filter(n => !n.read).length

  async function markAllRead() {
    if (!userId) return
    const unreadIds = notifications.filter(n => !n.read).map(n => n.id)
    if (!unreadIds.length) return
    const { data, error } = await supabase.from('notifications').update({ read: true }).in('id', unreadIds).select('id')
    if (error || data?.length !== unreadIds.length) {
      setError('Could not mark all notifications as read. Please retry.')
      return
    }
    setError('')
    setNotifications(prev => prev.map(n => unreadIds.includes(n.id) ? { ...n, read: true } : n))
  }

  return (
    <div className="relative" ref={dropdownRef} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        setOpen(false)
        dropdownRef.current?.querySelector('button')?.focus()
      }
    }}>
      <button
        onClick={() => setOpen(o => !o)}
        className="relative p-2 rounded-xl text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors"
        aria-label="Notifications" aria-expanded={open}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span
            className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center"
            style={{ background: 'var(--forest)' }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <PushSetup open={open} />
      {open && (
        <div className="absolute -right-12 top-full mt-2 w-80 max-w-[92vw] max-h-96 overflow-y-auto bg-white rounded-2xl border border-stone-200 shadow-xl z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 sticky top-0 bg-white">
            <span className="text-sm font-semibold text-stone-700">Notifications</span>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="text-xs font-medium flex items-center gap-1 text-stone-500 hover:text-stone-700"
              >
                <Check className="w-3 h-3" /> Mark all read
              </button>
            )}
          </div>
          {error && <p role="alert" className="p-3 text-sm">{error}</p>}
          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-stone-400">
              {!error && 'No notifications yet'}
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {notifications.map(n => (
                <li key={n.id}>
                  <Link
                    href={`/trips/${n.trip_id}`}
                    onClick={() => setOpen(false)}
                    className={`block px-4 py-3 hover:bg-stone-50 transition-colors ${n.read ? '' : 'bg-amber-50/50'}`}
                  >
                    <p className="text-sm text-stone-700 leading-snug">{n.message}</p>
                    <p className="text-xs text-stone-400 mt-1">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
