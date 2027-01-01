'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { mergeMessages } from '@/lib/chat-messages'
import { Avatar } from '@/components/trips/MemberList'
import { format } from 'date-fns'
import { Send, Pin, PinOff } from 'lucide-react'

interface Message {
  id: string
  trip_id: string
  user_id: string
  content: string
  pinned: boolean
  created_at: string
  users: { id: string; name: string; avatar_url: string | null } | null
}

interface Props {
  initialLoadFailed?: boolean
  tripId: string
  currentUserId: string
  currentUser: { name: string; avatar_url: string | null }
  isCreator: boolean
  initialMessages: Message[]
  initialPins: Message[]
}

export default function ChatClient({ initialLoadFailed = false, tripId, currentUserId, currentUser, isCreator, initialMessages, initialPins }: Props) {
  const supabase = createClient()
  const [messages, setMessages] = useState(initialMessages)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [pins, setPins] = useState(initialPins)
  const [hasEarlier, setHasEarlier] = useState(initialMessages.length === 100)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [historyError, setHistoryError] = useState(initialLoadFailed ? 'Could not load messages. Please retry.' : '')
  const [initialFailed, setInitialFailed] = useState(initialLoadFailed)
  const pendingId = useRef<string | null>(null)
  const skipScroll = useRef(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Scroll to bottom on new messages
  useEffect(() => {
    if (skipScroll.current) { skipScroll.current = false; return }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Real-time subscription
  useEffect(() => {
    const channel = supabase
      .channel(`chat:${tripId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `trip_id=eq.${tripId}` },
        async (payload) => {
          // Fetch user details for the new message
          const { data: msg } = await supabase
            .from('messages')
            .select('*, users(id, name, avatar_url)')
            .eq('id', payload.new.id)
            .single()
          if (msg) setMessages(prev => mergeMessages(prev, [msg as Message]))
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `trip_id=eq.${tripId}` },
        (payload) => {
          setMessages(prev => prev.map(m => m.id === payload.new.id ? { ...m, ...payload.new } : m))
          supabase.from('messages').select('*, users(id, name, avatar_url)').eq('trip_id', tripId).eq('pinned', true).order('created_at').then(({ data }) => { if (data) setPins(data as Message[]) })
        }
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [tripId, supabase])

  async function retryInitial() {
    const [history, pinned] = await Promise.all([
      supabase.from('messages').select('*, users(id, name, avatar_url)').eq('trip_id', tripId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100),
      supabase.from('messages').select('*, users(id, name, avatar_url)').eq('trip_id', tripId).eq('pinned', true).order('created_at'),
    ])
    if (history.error || pinned.error) return
    setMessages(prev => mergeMessages(prev, history.data as Message[]))
    setPins(pinned.data as Message[])
    setHasEarlier(history.data.length === 100)
    setInitialFailed(false)
    setHistoryError('')
  }

  async function loadEarlier() {
    if (!messages.length || loadingEarlier) return
    setLoadingEarlier(true)
    setHistoryError('')
    const { data, error } = await supabase.from('messages')
      .select('*, users(id, name, avatar_url)').eq('trip_id', tripId)
      .or(`created_at.lt.${messages[0].created_at},and(created_at.eq.${messages[0].created_at},id.lt.${messages[0].id})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100)
    if (!error && data) {
      skipScroll.current = true
      setMessages(prev => [...(data as Message[]).reverse().filter(m => !prev.some(p => p.id === m.id)), ...prev])
      setHasEarlier(data.length === 100)
    } else {
      setHistoryError('Could not load earlier messages. Please retry.')
    }
    setLoadingEarlier(false)
  }

  async function sendMessage() {
    if (!input.trim() || sending) return
    setSending(true)
    setSendError('')
    const content = input.trim()
    const id = pendingId.current ?? crypto.randomUUID()
    pendingId.current = id
    const { data, error } = await supabase.from('messages').insert({
      id, trip_id: tripId, user_id: currentUserId, content, pinned: false,
    }).select('*, users(id, name, avatar_url)').single()
    let confirmed = data as Message | null
    if (error) {
      const existing = await supabase.from('messages').select('*, users(id, name, avatar_url)').eq('id', id).maybeSingle()
      confirmed = existing.data as Message | null
    }
    if (confirmed) {
      setMessages(prev => mergeMessages(prev, [confirmed!]))
      setInput(prev => prev.trim() === content ? '' : prev)
      pendingId.current = null
      fetch('/api/push/notify-message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tripId, messageId: id }) }).catch(() => {})
    } else {
      setSendError('Message could not be sent. Your draft is saved here; retry when connected.')
    }
    setSending(false)
    inputRef.current?.focus()
  }

  async function togglePin(msg: Message) {
    const { error } = await supabase
      .from('messages')
      .update({ pinned: !msg.pinned })
      .eq('id', msg.id).select('id').single()
    if (error) { setSendError('Could not update the pin. Please retry.'); return }
    setPins(prev => msg.pinned ? prev.filter(pin => pin.id !== msg.id) : mergeMessages(prev, [{ ...msg, pinned: true }]))
    setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, pinned: !m.pinned } : m))
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const pinnedMessages = pins

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Pinned messages */}
      {pinnedMessages.length > 0 && (
        <div className="border-b px-4 py-2 shrink-0" style={{ background: 'var(--tint-recommended)', borderColor: 'rgba(188,138,54,0.4)' }}>
          <p className="kicker mb-1.5 flex items-center gap-1" style={{ color: 'var(--ochre)' }}>
            <Pin className="w-3 h-3" /> Pinned
          </p>
          {pinnedMessages.map(m => (
            <p key={m.id} className="text-xs truncate" style={{ color: 'var(--ink)' }}>{m.users?.name}: {m.content}</p>
          ))}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-4">
        {historyError && <p role="alert" className="text-sm">{historyError}</p>}
        {initialFailed && <button onClick={retryInitial}>Retry loading messages</button>}
        {hasEarlier && <button onClick={loadEarlier} disabled={loadingEarlier} className="underline text-sm">{loadingEarlier ? 'Loading…' : 'Load earlier messages'}</button>}
        {!initialFailed && messages.length === 0 && (
          <div className="text-center text-stone-400 text-sm py-12">
            No messages yet — say hi to your crew! 👋
          </div>
        )}

        {messages.map((msg, i) => {
          const isMe = msg.user_id === currentUserId
          const prevMsg = messages[i - 1]
          const isSameAuthor = prevMsg?.user_id === msg.user_id &&
            (new Date(msg.created_at).getTime() - new Date(prevMsg.created_at).getTime()) < 5 * 60 * 1000
          const user = msg.users ?? { name: 'Unknown', avatar_url: null, id: msg.user_id }

          return (
            <div key={msg.id} className={`flex gap-2.5 ${isMe ? 'flex-row-reverse' : ''} group`}>
              {!isSameAuthor && !isMe && (
                <Avatar user={user} size="sm" />
              )}
              {isSameAuthor && !isMe && <div className="w-7 shrink-0" />}

              <div className={`max-w-[75%] ${isMe ? 'items-end' : 'items-start'} flex flex-col gap-0.5`}>
                {!isSameAuthor && !isMe && (
                  <span className="font-mono-data text-[10px] uppercase tracking-wider ml-1" style={{ color: 'var(--muted-text)' }}>{user.name}</span>
                )}
                <div className="flex items-end gap-1.5">
                  {msg.pinned && <Pin className="w-3 h-3 shrink-0" style={{ color: 'var(--ochre)' }} />}
                  <div
                    className="px-3.5 py-2.5 text-sm leading-relaxed"
                    style={isMe
                      ? { background: 'var(--ember)', color: '#fff', borderRadius: '12px 3px 12px 12px' }
                      : { background: 'var(--canvas-raised)', border: '1px solid var(--hairline)', color: 'var(--ink)', borderRadius: '3px 12px 12px 12px' }}
                  >
                    {msg.content}
                  </div>
                </div>
                <span className="font-mono-data text-[10px] uppercase tracking-wider px-1" style={{ color: 'var(--muted-text)' }}>
                  {format(new Date(msg.created_at), 'HH:mm')}
                </span>
              </div>

              {/* Pin action (creator only) */}
              {isCreator && (
                <button
                  aria-label={msg.pinned ? "Unpin message" : "Pin message"}
                  onClick={() => togglePin(msg)}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 self-center p-1 rounded-lg hover:bg-stone-100 transition-all text-stone-400 hover:text-amber-500"
                >
                  {msg.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {sendError && <p role="alert" className="px-4 text-sm text-red-700">{sendError}</p>}
      {/* Input */}
      <div className="border-t px-4 py-3 shrink-0" style={{ borderColor: 'var(--hairline)', background: 'var(--canvas)' }}>
        <div className="flex items-end gap-2">
          <Avatar user={currentUser} size="sm" />
          <div className="flex-1 border rounded-full overflow-hidden flex items-end"
            style={{ background: 'var(--canvas-raised)', borderColor: 'var(--hairline-strong)' }}>
            <textarea
              ref={inputRef}
              aria-label="Message the group"
              value={input}
              onChange={e => { setInput(e.target.value); pendingId.current = null }}
              onKeyDown={handleKeyDown}
              placeholder="Message the group…"
              rows={1}
              className="flex-1 px-4 py-2.5 text-sm resize-none outline-none bg-transparent max-h-32"
              style={{ lineHeight: '1.4', color: 'var(--ink)' }}
            />
          </div>
          <button
            aria-label="Send message"
            onClick={sendMessage}
            disabled={!input.trim() || sending}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white transition-opacity disabled:opacity-40 shrink-0"
            style={{ background: 'var(--ember)' }}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
