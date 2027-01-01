'use client'

import { useId, useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { PackingItem, WeatherHighlight, ItemType, ScaledMultiplier } from '@/types/database'
import { CATEGORIES, scaleQuantity } from '@/lib/packing'
import { groupCoverage, guestKit, byPriority } from '@/lib/packing-progress'
import { Plus, RefreshCw, ChevronDown, Check, Users, User as UserIcon, BarChart3, MessageCircle, Pencil, Search, Download, Backpack } from 'lucide-react'
import { categoryIcon } from './category-icons'
import { Avatar } from '@/components/trips/MemberList'

interface Claim {
  id: string
  item_id: string
  trip_id: string
  user_id: string
  quantity_claimed: number
  confirmed: boolean
  note: string | null
  created_at: string
  users: { id: string; name: string; avatar_url: string | null } | null
}

type ItemChange = Pick<PackingItem, 'id'> & Partial<PackingItem>

type ClaimChange = { upsert: Claim } | { remove: string }

const NOTE_MAX = 280

// Optional note / gear-suggestion textarea, shared by the group & personal
// claim editors. The parent owns the value; we cap length here as the app-layer
// guard (the DB also has a 280-char CHECK as defense-in-depth).
function NoteTextarea({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-stone-500 mb-1">
        Add a note or suggest alternative gear (optional)
      </label>
      <textarea
        id={id}
        value={value}
        onChange={e => onChange(e.target.value.slice(0, NOTE_MAX))}
        rows={2}
        placeholder="e.g. I have a 4-person tent I can bring instead"
        className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none bg-white resize-none"
        onFocus={e => e.target.style.boxShadow = '0 0 0 2px #c0532a40'}
        onBlur={e => e.target.style.boxShadow = ''}
      />
      <div className="text-[10px] text-stone-400 text-right">{value.length}/{NOTE_MAX}</div>
    </div>
  )
}

// Renders the claimers' note indicators and an inline reveal of the selected
// note, attributed to the claimer. `note` text is rendered as a React child,
// so any HTML/script in it is escaped — no XSS surface. `currentUserId` enables
// the "Edit note" affordance on the viewer's own claim.
function ClaimNotes({
  claims,
  currentUserId,
  onEditOwnNote,
}: {
  claims: Claim[]
  currentUserId: string
  onEditOwnNote?: () => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const noted = claims.filter(c => c.note && c.note.trim() && c.users)
  if (noted.length === 0) return null
  const open = noted.find(c => c.id === openId)
  return (
    <div className="mt-1.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        {noted.map(c => (
          <button
            key={c.id}
            onClick={() => setOpenId(openId === c.id ? null : c.id)}
            title={`Note from ${c.users!.name}`}
            className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors ${
              openId === c.id
                ? 'border-stone-300 bg-stone-100 text-stone-700'
                : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
            }`}
          >
            <MessageCircle className="w-3 h-3" />
            {c.users!.name.split(' ')[0]}
          </button>
        ))}
      </div>
      {open && (
        <div className="mt-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
          <p className="text-xs font-medium text-stone-600">{open.users!.name}</p>
          <p className="text-sm text-stone-700 mt-0.5 whitespace-pre-wrap break-words">{open.note}</p>
          {open.user_id === currentUserId && onEditOwnNote && (
            <button
              onClick={onEditOwnNote}
              className="mt-1.5 text-xs text-stone-400 underline hover:text-stone-600"
            >
              Edit note
            </button>
          )}
        </div>
      )}
    </div>
  )
}

interface Member {
  id: string
  name: string
  avatar_url: string | null
}

interface Props {
  initialGroup: boolean
  offlineTrip: { name: string; location_name: string; lat: number; lng: number; start_date: string; end_date: string }
  tripId: string
  currentUserId: string
  isCreator: boolean
  initialItems: PackingItem[]
  initialClaims: Claim[]
  members: Member[]
  nightCount: number
}

type Filter = 'all' | 'unclaimed' | 'needed' | 'mine' | 'covered'

// Priority → row tint + left-accent colour (Field Edition).
const HIGHLIGHT_COLORS: Record<WeatherHighlight, { bg: string; accent: string }> = {
  red: { bg: 'var(--tint-essential)', accent: 'var(--signal-red)' },
  yellow: { bg: 'var(--tint-recommended)', accent: 'var(--ochre)' },
  grey: { bg: 'var(--canvas-raised)', accent: 'transparent' },
}

// Rubber-stamp priority tag styling. Essential = white on signal-red (rotated);
// Recommended = ochre text + border; Optional = muted, faint border, no rotation.
const STAMP_STYLE: Record<WeatherHighlight, { style: React.CSSProperties; rotate: boolean }> = {
  red: { style: { background: 'var(--signal-red)', color: '#fff' }, rotate: true },
  yellow: { style: { color: 'var(--ochre)', border: '1.5px solid var(--ochre)' }, rotate: true },
  grey: { style: { color: 'var(--muted-text)', border: '1px solid var(--hairline-strong)' }, rotate: false },
}

// Type tags: Group = white on Pine; Individual = ink text+border; Scaled = dusk-blue.
const TYPE_META: Record<ItemType, { label: string; icon: typeof Users; style: React.CSSProperties }> = {
  group: { label: 'Group', icon: Users, style: { background: 'var(--pine)', color: '#efe8d8' } },
  personal: { label: 'Individual', icon: UserIcon, style: { color: 'var(--ink)', border: '1.5px solid var(--ink)' } },
  scaled: { label: 'Scaled', icon: BarChart3, style: { color: 'var(--dusk-blue)', border: '1.5px solid var(--dusk-blue)' } },
}

const SCALED_LABEL: Record<ScaledMultiplier, string> = {
  per_person: 'per person',
  per_night: 'per night',
  per_person_per_night: 'per person/night',
}

const TYPE_CYCLE: ItemType[] = ['group', 'personal', 'scaled']

function getItemType(item: PackingItem): ItemType {
  return item.item_type ?? 'group'
}

// The effective priority drives the badge label, sort order and row colour.
// A per-trip owner override (Module 3) takes precedence over the weather-derived
// default; when no override is set we fall back to weather_highlight.
function effectiveHighlight(item: PackingItem): WeatherHighlight {
  return item.priority_override ?? item.weather_highlight
}

function highlightLabel(level: PackingItem['weather_highlight']) {
  return level === 'red' ? 'Essential' : level === 'yellow' ? 'Recommended' : 'Optional'
}

const PRIORITY_OPTIONS: { level: WeatherHighlight; label: string }[] = [
  { level: 'red', label: 'Essential' },
  { level: 'yellow', label: 'Recommended' },
  { level: 'grey', label: 'Optional' },
]

// The priority badge. Read-only for members; for the trip owner it becomes an
// inline picker. A pencil marks items whose priority was customised from the
// default. The actual write is owner-gated server-side via the
// set_item_priority_override RPC (see onChange handlers in the rows).
function PriorityBadge({
  item,
  isCreator,
  onChange,
}: {
  item: PackingItem
  isCreator: boolean
  onChange: (level: WeatherHighlight | null) => void
}) {
  const [open, setOpen] = useState(false)
  const effective = effectiveHighlight(item)
  const stamp = STAMP_STYLE[effective]
  const overridden = item.priority_override != null

  const stampInner = (
    <span
      className="stamp inline-flex items-center gap-1"
      style={{ ...stamp.style, transform: stamp.rotate ? 'rotate(-2deg)' : 'none' }}
    >
      {highlightLabel(effective)}
      {overridden && <Pencil className="w-2.5 h-2.5 opacity-70" />}
    </span>
  )

  if (!isCreator) return stampInner

  return (
    <span className="relative inline-block">
      <button
        onClick={() => setOpen(o => !o)}
        title={overridden ? 'Priority customised — click to change' : 'Click to change priority'}
        className="inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
      >
        {stampInner}
        <ChevronDown className="w-2.5 h-2.5" style={{ color: 'var(--muted-text)' }} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute z-20 mt-1 left-0 rounded-[3px] border py-1 min-w-[150px] shadow-lg"
            style={{ background: 'var(--canvas-raised)', borderColor: 'var(--hairline-strong)' }}>
            {PRIORITY_OPTIONS.map(opt => (
              <button
                key={opt.level}
                onClick={() => { onChange(opt.level); setOpen(false) }}
                className="w-full text-left text-xs px-3 py-1.5 flex items-center justify-between hover:opacity-80"
                style={{ color: 'var(--ink)', fontWeight: effective === opt.level ? 700 : 400 }}
              >
                {opt.label}
                {effective === opt.level && <Check className="w-3 h-3" style={{ color: 'var(--ember)' }} />}
              </button>
            ))}
            {overridden && (
              <button
                onClick={() => { onChange(null); setOpen(false) }}
                className="w-full text-left text-xs px-3 py-1.5 mt-1 border-t hover:opacity-80"
                style={{ color: 'var(--muted-text)', borderColor: 'var(--hairline)' }}
              >
                Reset to default
              </button>
            )}
          </div>
        </>
      )}
    </span>
  )
}

function ItemTypeBadge({
  item,
  isCreator,
  onTypeChange,
}: {
  item: PackingItem
  isCreator: boolean
  onTypeChange: (newType: ItemType) => void
}) {
  const type = getItemType(item)
  const meta = TYPE_META[type]
  const Icon = meta.icon
  const Tag = isCreator ? 'button' : 'span'

  function cycle() {
    if (!isCreator) return
    const next = TYPE_CYCLE[(TYPE_CYCLE.indexOf(type) + 1) % TYPE_CYCLE.length]
    onTypeChange(next)
  }

  return (
    <Tag
      onClick={isCreator ? cycle : undefined}
      title={isCreator ? 'Click to change type' : `Item type: ${meta.label}`}
      className={`inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 font-mono-data uppercase tracking-wider text-[10px] font-bold ${
        isCreator ? 'cursor-pointer hover:opacity-80' : ''
      }`}
      style={meta.style}
    >
      <Icon className="w-3 h-3" />
      {meta.label}
    </Tag>
  )
}

// Kit-coverage meter: kicker label + big Newsreader fraction over a split bar.
function CoverageMeter({ label, covered, total, color }: { label: string; covered: number; total: number; color: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(1, covered / total)) : 0
  return (
    <div className="flex-1 min-w-0">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className="kicker truncate">{label}</span>
        <span className="font-display font-semibold text-2xl leading-none shrink-0" style={{ color: 'var(--ink)' }}>
          {covered}<span style={{ color: 'var(--muted-text)' }}>/{total}</span>
        </span>
      </div>
      <div className="flex h-2 rounded-[2px] overflow-hidden" style={{ background: 'var(--hairline)' }}>
        <div style={{ flex: pct, background: color, transition: 'flex 0.2s ease' }} />
        <div style={{ flex: 1 - pct }} />
      </div>
    </div>
  )
}

function GroupItemRow({
  item,
  claims,
  currentUserId,
  tripId,
  isCreator,
  memberCount,
  nightCount,
  onClaimsChange,
  onItemUpdate,
}: {
  item: PackingItem
  claims: Claim[]
  currentUserId: string
  tripId: string
  isCreator: boolean
  memberCount: number
  nightCount: number
  onClaimsChange: (change: ClaimChange) => void
  onItemUpdate: (item: ItemChange) => void
}) {
  const supabase = createClient()
  const myClaim = claims.find(c => c.user_id === currentUserId)
  const totalClaimed = claims.reduce((s, c) => s + c.quantity_claimed, 0)
  const isCovered = totalClaimed >= item.quantity
  const [editing, setEditing] = useState(false)
  const [qty, setQty] = useState(myClaim?.quantity_claimed ?? Math.max(1, item.quantity - totalClaimed))
  const [note, setNote] = useState(myClaim?.note ?? '')
  const [editingItemQty, setEditingItemQty] = useState(false)
  const [itemQty, setItemQty] = useState(item.quantity)
  const [loading, setLoading] = useState(false)
  const [claimError, setClaimError] = useState('')

  const isScaled = getItemType(item) === 'scaled'
  const suggestedQty = isScaled
    ? scaleQuantity(item.base_quantity ?? 1, item.scaled_multiplier, memberCount, nightCount)
    : null

  // Populate the editor from the current claim before opening it.
  function startEdit() {
    setQty(myClaim?.quantity_claimed ?? Math.max(1, item.quantity - totalClaimed))
    setNote(myClaim?.note ?? '')
    setEditing(true)
  }

  async function claimItem() {
    setLoading(true)
    setClaimError('')
    const { data, error } = await supabase
      .from('item_claims')
      .insert({ item_id: item.id, trip_id: tripId, user_id: currentUserId, quantity_claimed: qty, confirmed: true, note: note.trim() || null })
      .select('*, users(id, name, avatar_url)')
      .single()
    if (data) {
      onClaimsChange({ upsert: data as Claim })
      setEditing(false)
    } else {
      setClaimError(error?.message ?? 'Could not save your claim. Please retry.')
    }
    setLoading(false)
  }

  async function updateClaim() {
    if (!myClaim) return
    setLoading(true)
    setClaimError('')
    const { data, error } = await supabase
      .from('item_claims')
      .update({ quantity_claimed: qty, note: note.trim() || null })
      .eq('id', myClaim.id)
      .select('*, users(id, name, avatar_url)')
      .single()
    if (data) {
      onClaimsChange({ upsert: data as Claim })
      setEditing(false)
    } else {
      setClaimError(error?.message ?? 'Could not save your claim. Please retry.')
    }
    setLoading(false)
  }

  async function unclaim() {
    if (!myClaim) return
    setLoading(true)
    setClaimError('')
    try {
      const { data, error } = await supabase.from('item_claims').delete().eq('id', myClaim.id).select('id').single()
      if (error || !data) throw error
      onClaimsChange({ remove: myClaim.id })
    } catch {
      setClaimError('Could not remove your claim. Please retry.')
    } finally {
      setLoading(false)
    }
  }

  async function saveItemQty() {
    setLoading(true)
    setClaimError('')
    const quantity = Math.max(1, itemQty)
    const { error } = await supabase.rpc('set_item_quantity_override', { p_item_id: item.id, p_quantity: quantity })
    if (!error) { onItemUpdate({ id: item.id, quantity, quantity_override: quantity }); setEditingItemQty(false) }
    else setClaimError('Could not save quantity. Please retry.')
    setLoading(false)
  }

  const colors = HIGHLIGHT_COLORS[effectiveHighlight(item)]

  return (
    <div className="rounded-[3px] p-3.5 transition-all"
      style={{
        background: colors.bg,
        border: '1px solid var(--hairline)',
        borderLeft: `3px solid ${colors.accent === 'transparent' ? 'var(--hairline)' : colors.accent}`,
      }}>
      <div className="flex items-start gap-3">
        <div className="w-5 h-5 mt-0.5 rounded-full border-2 shrink-0 flex items-center justify-center transition-all"
          style={isCovered
            ? { borderColor: 'var(--confirm-green)', background: 'var(--confirm-green)' }
            : { borderColor: 'var(--hairline-strong)' }}>
          {isCovered && <Check className="w-3 h-3 text-white" />}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{item.name}</span>
            {item.quantity > 1 && !editingItemQty && (
              <span className="font-mono-data text-[10px] uppercase tracking-wider" style={{ color: 'var(--muted-text)' }}>×{item.quantity} needed</span>
            )}

          </div>

          {isScaled && (
            <p className="text-xs mt-1" style={{ color: 'var(--ochre)' }}>
              Scaled {item.scaled_multiplier ? `(${SCALED_LABEL[item.scaled_multiplier]})` : ''} — suggested {suggestedQty} for {memberCount} {memberCount === 1 ? 'person' : 'people'}, {nightCount} {nightCount === 1 ? 'night' : 'nights'}
            </p>
          )}

          {item.highlight_reason && (
            <p className="text-xs text-stone-500 mt-0.5">{item.highlight_reason}</p>
          )}

          {/* Claimers */}
          {claims.length > 0 && (
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              {claims.map(c => c.users && (
                <div key={c.id} className="flex items-center gap-1 text-xs rounded-[3px] px-2 py-0.5"
                  style={{ background: 'var(--canvas-raised)', border: '1px solid var(--hairline)' }}>
                  <Avatar user={c.users} size="sm" />
                  <span style={{ color: 'var(--ink)' }}>{c.users.name.split(' ')[0]}</span>
                  {c.quantity_claimed > 1 && <span style={{ color: 'var(--muted-text)' }}>×{c.quantity_claimed}</span>}
                </div>
              ))}
              <span className="font-mono-data text-[10px] uppercase tracking-wider"
                style={{ color: isCovered ? 'var(--confirm-green)' : (item.quantity > 1 ? 'var(--signal-red)' : 'var(--muted-text)') }}>
                {totalClaimed}/{item.quantity} claimed{item.quantity > 1 && totalClaimed < item.quantity ? ` · ${item.quantity - totalClaimed} still needed` : ''}
              </span>
            </div>
          )}

          {/* Claim notes / gear suggestions */}
          <details className="mt-2">
            <summary className="text-xs underline cursor-pointer">Notes and item details</summary>
            <div className="flex flex-wrap gap-2 mt-2">
            <PriorityBadge
              item={item}
              isCreator={isCreator}
              onChange={async (level) => {
                setClaimError('')
                const { error } = await supabase.rpc('set_item_priority_override', { p_item_id: item.id, p_priority: level })
                if (error) setClaimError('Could not update priority. Please retry.')
                else onItemUpdate({ id: item.id, priority_override: level })
              }}
            />
            <ItemTypeBadge
              item={item}
              isCreator={isCreator}
              onTypeChange={async (newType) => {
                const update: { item_type: ItemType; scaled_multiplier?: ScaledMultiplier | null } = { item_type: newType }
                if (newType !== 'scaled') update.scaled_multiplier = null
                else if (!item.scaled_multiplier) update.scaled_multiplier = 'per_person'
                setClaimError('')
                const { data, error } = await supabase
                  .from('packing_items')
                  .update(update)
                  .eq('id', item.id)
                  .select()
                  .single()
                if (error || !data) setClaimError('Could not update item type. Please retry.')
                else onItemUpdate({ id: item.id, item_type: data.item_type, scaled_multiplier: data.scaled_multiplier })
              }}
            />
            </div>
          <ClaimNotes claims={claims} currentUserId={currentUserId} onEditOwnNote={startEdit} />
          {/* Quantity override (creator-only) */}
          {isCreator && (
            <div className="mt-1.5">
              {editingItemQty ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-500">Total needed:</span>
                  <div className="flex items-center gap-1 border border-stone-200 rounded-lg overflow-hidden bg-white">
                    <button aria-label="Decrease total needed" onClick={() => setItemQty(q => Math.max(1, q - 1))} className="px-2 py-0.5 text-stone-500 hover:bg-stone-50">−</button>
                    <span className="px-2 text-xs font-medium text-stone-700">{itemQty}</span>
                    <button aria-label="Increase total needed" onClick={() => setItemQty(q => q + 1)} className="px-2 py-0.5 text-stone-500 hover:bg-stone-50">+</button>
                  </div>
                  <button onClick={saveItemQty} disabled={loading} className="text-xs font-medium px-2 py-0.5 rounded-lg text-white" style={{ background: 'var(--forest)' }}>
                    {loading ? '…' : 'Save'}
                  </button>
                  <button onClick={() => { setEditingItemQty(false); setItemQty(item.quantity) }} className="text-xs text-stone-400">Cancel</button>
                </div>
              ) : (
                <button onClick={() => { setItemQty(item.quantity); setEditingItemQty(true) }} className="text-xs text-stone-400 underline hover:text-stone-600">
                  Override quantity
                </button>
              )}
            </div>
          )}


          </details>
        </div>

        {/* My claim controls — right-hand column (compact) */}
        <div className="shrink-0 flex flex-col items-end gap-1">
          {!myClaim && !editing && (
            <button
              onClick={() => startEdit()}
              className="text-xs font-semibold px-2.5 py-1 rounded-[3px] transition-opacity whitespace-nowrap text-white hover:opacity-90"
              style={{ background: 'var(--ember)' }}
            >
              + I&apos;ll bring this
            </button>
          )}

          {!editing && myClaim && (
            <>
              <span className="text-xs text-stone-500 whitespace-nowrap">
                You: ×{myClaim.quantity_claimed}
              </span>
              <div className="flex items-center gap-2">
                <button onClick={startEdit}
                  className="text-xs text-stone-400 underline hover:text-stone-600">
                  Edit
                </button>
                {!myClaim.note && (
                  <button onClick={startEdit}
                    className="text-xs text-stone-400 underline hover:text-stone-600">
                    Add note
                  </button>
                )}
                <button onClick={unclaim} disabled={loading} className="text-xs text-red-400 underline hover:text-red-600">
                  Unclaim
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {claimError && <p role="alert" className="text-sm text-red-700">{claimError}</p>}
      {/* Full-width editor (drops below the row when editing) */}
      {editing && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 border border-stone-200 rounded-lg overflow-hidden bg-white">
              <button aria-label="Decrease claim quantity" onClick={() => setQty(q => Math.max(1, q - 1))} className="px-2 py-1 text-stone-500 hover:bg-stone-50">−</button>
              <span className="px-2 text-sm font-medium text-stone-700">{qty}</span>
              <button aria-label="Increase claim quantity" onClick={() => setQty(q => q + 1)} className="px-2 py-1 text-stone-500 hover:bg-stone-50">+</button>
            </div>
            <button
              onClick={myClaim ? updateClaim : claimItem}
              disabled={loading}
              className="text-xs font-medium px-2.5 py-1 rounded-lg text-white transition-opacity disabled:opacity-60"
              style={{ background: 'var(--forest)' }}
            >
              {loading ? '…' : 'Confirm'}
            </button>
            <button onClick={() => setEditing(false)} className="text-xs text-stone-400 hover:text-stone-600">Cancel</button>
          </div>
          <NoteTextarea value={note} onChange={setNote} />
        </div>
      )}
    </div>
  )
}

function PersonalItemRow({
  item,
  claims,
  currentUserId,
  tripId,
  members,
  isCreator,
  onClaimsChange,
  onItemUpdate,
}: {
  item: PackingItem
  claims: Claim[]
  currentUserId: string
  tripId: string
  members: Member[]
  isCreator: boolean
  onClaimsChange: (change: ClaimChange) => void
  onItemUpdate: (item: ItemChange) => void
}) {
  const supabase = createClient()
  const myClaim = claims.find(c => c.user_id === currentUserId)
  const confirmedCount = claims.filter(c => c.confirmed).length
  const memberCount = members.length
  const allConfirmed = memberCount > 0 && confirmedCount >= memberCount
  const [loading, setLoading] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [note, setNote] = useState(myClaim?.note ?? '')

  const [saveError, setSaveError] = useState('')
  async function togglePacked() {
    setLoading(true)
    setSaveError('')
    if (myClaim?.confirmed) {
      const { error } = await supabase.from('item_claims').delete().eq('id', myClaim.id).select('id').single()
      if (error) setSaveError('Couldn’t unmark this item. Try again.')
      else onClaimsChange({ remove: myClaim.id })
    } else {
      const query = myClaim
        ? supabase.from('item_claims').update({ confirmed: true }).eq('id', myClaim.id)
        : supabase.from('item_claims').insert({ item_id: item.id, trip_id: tripId, user_id: currentUserId, quantity_claimed: 1, confirmed: true })
      const { data } = await query.select('*, users(id, name, avatar_url)').single()
      if (data) onClaimsChange({ upsert: data as Claim })
      else setSaveError('Couldn’t mark this item packed. Try again.')
    }
    setLoading(false)
  }

  function startEditNote() {
    setNote(myClaim?.note ?? '')
    setEditingNote(true)
  }

  async function saveNote() {
    if (!myClaim) return
    setSaveError('')
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('item_claims')
        .update({ note: note.trim() || null })
        .eq('id', myClaim.id)
        .select('*, users(id, name, avatar_url)')
        .single()
      if (error || !data) throw error
      onClaimsChange({ upsert: data as Claim })
      setEditingNote(false)
    } catch {
      setSaveError('Could not save note. Please retry.')
    } finally {
      setLoading(false)
    }
  }

  const essential = effectiveHighlight(item) === 'red'
  return (
    <div className="personal-row">
      <button className="pack-toggle" aria-pressed={!!myClaim?.confirmed} disabled={loading}
        onClick={togglePacked} aria-label={(myClaim?.confirmed ? 'Unmark ' : 'Mark packed · ') + item.name}>
        <span className="pack-check">{myClaim?.confirmed && <Check size={16} />}</span>
        <span>{item.name}{item.quantity > 1 && !/\(x\d+\)/.test(item.name) && ' × ' + item.quantity}</span>
        {essential && <span className="priority">Essential</span>}
      </button>
      {saveError && <p role="alert" className="text-sm">{saveError}</p>}
      {item.highlight_reason && <p className="text-xs text-stone-500 mb-1">{item.highlight_reason}</p>}
      <details>
        <summary>Details &amp; notes</summary>
          {/* Per-member confirmation grid */}
          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
            {members.map(member => {
              const claim = claims.find(c => c.user_id === member.id)
              const confirmed = !!claim?.confirmed
              const isMe = member.id === currentUserId
              return (
                <div
                  key={member.id}
                  title={`${member.name}${confirmed ? ' — packed' : ' — not yet'}`}
                  className={`relative rounded-full ${
                    isMe ? 'ring-2 ring-offset-1' : ''
                  }`}
                  style={isMe ? { boxShadow: confirmed ? 'inset 0 0 0 2px var(--confirm-green)' : 'inset 0 0 0 2px var(--hairline-strong)' } : {}}
                >
                  <div className={`rounded-full ${confirmed ? 'opacity-100' : 'opacity-50 grayscale'}`}>
                    <Avatar user={member} size="sm" />
                  </div>
                  {confirmed && (
                    <span className="absolute -bottom-0.5 -right-0.5 rounded-full w-3 h-3 flex items-center justify-center border border-white"
                      style={{ background: 'var(--confirm-green)' }}>
                      <Check className="w-2 h-2 text-white" strokeWidth={3} />
                    </span>
                  )}
                </div>
              )
            })}
            <span className="font-mono-data text-[10px] uppercase tracking-wider ml-1"
              style={{ color: allConfirmed ? 'var(--confirm-green)' : 'var(--muted-text)' }}>
              {confirmedCount}/{memberCount} confirmed
            </span>
          </div>

            <div className="flex flex-wrap gap-2 mt-2">
            <PriorityBadge
              item={item}
              isCreator={isCreator}
              onChange={async (level) => {
                setSaveError('')
                const { error } = await supabase.rpc('set_item_priority_override', { p_item_id: item.id, p_priority: level })
                if (error) setSaveError('Could not update priority. Please retry.')
                else onItemUpdate({ id: item.id, priority_override: level })
              }}
            />
            <ItemTypeBadge
              item={item}
              isCreator={isCreator}
              onTypeChange={async (newType) => {
                const update: { item_type: ItemType; scaled_multiplier?: ScaledMultiplier | null } = { item_type: newType }
                if (newType !== 'scaled') update.scaled_multiplier = null
                else if (!item.scaled_multiplier) update.scaled_multiplier = 'per_person'
                setSaveError('')
                const { data, error } = await supabase
                  .from('packing_items')
                  .update(update)
                  .eq('id', item.id)
                  .select()
                  .single()
                if (error || !data) setSaveError('Could not update item type. Please retry.')
                else onItemUpdate({ id: item.id, item_type: data.item_type, scaled_multiplier: data.scaled_multiplier })
              }}
            />
            </div>
          <ClaimNotes claims={claims} currentUserId={currentUserId} onEditOwnNote={startEditNote} />
        {myClaim && !editingNote && <button className="underline text-sm py-2" onClick={startEditNote}>
          {myClaim.note ? 'Edit note' : 'Add note'}
        </button>}
      </details>

      {/* Full-width note editor (drops below the row when editing) */}
      {myClaim && editingNote && (
        <div className="mt-3 space-y-2">
          <NoteTextarea value={note} onChange={setNote} />
          <div className="flex items-center gap-2">
            <button
              onClick={saveNote}
              disabled={loading}
              className="text-xs font-medium px-2.5 py-1 rounded-lg text-white transition-opacity disabled:opacity-60"
              style={{ background: 'var(--forest)' }}
            >
              {loading ? '…' : 'Save note'}
            </button>
            <button onClick={() => setEditingNote(false)} className="text-xs text-stone-400 hover:text-stone-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function PackingListClient({
  initialGroup,
  offlineTrip,
  tripId,
  currentUserId,
  isCreator,
  initialItems,
  initialClaims,
  members: initialMembers,
  nightCount,
}: Props) {
  const supabase = createClient()
  const [items, setItems] = useState(initialItems)
  const [claims, setClaims] = useState(initialClaims)
  const [members, setMembers] = useState(initialMembers)
  const [filter, setFilter] = useState<Filter>(initialGroup ? 'all' : 'needed')
  const [offlineStatus, setOfflineStatus] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<'group' | 'individual'>(initialGroup ? 'group' : 'individual')
  const [regenerating, setRegenerating] = useState(false)
  // Add-custom-item state. `addingSection` holds the sectionKey (`<prefix>:<category>`)
  // of the one section whose inline add form is currently open, or null when closed.
  // The category is implied by the section, so there is no category picker.
  const [addingSection, setAddingSection] = useState<string | null>(null)
  const [newItemName, setNewItemName] = useState('')
  const [newItemCategory, setNewItemCategory] = useState(CATEGORIES[0])
  const [newItemQty, setNewItemQty] = useState(1)
  const [newItemType, setNewItemType] = useState<ItemType>('group')
  const [newItemMultiplier, setNewItemMultiplier] = useState<ScaledMultiplier>('per_person')

  const memberCount = Math.max(1, members.length)
  const supabaseRef = useRef(supabase)

  function handleClaimsChange(change: ClaimChange) {
    setClaims(prev => {
      const byId = new Map(prev.map(c => [c.id, c]))
      if ('remove' in change) byId.delete(change.remove)
      else byId.set(change.upsert.id, change.upsert)
      return Array.from(byId.values())
    })
  }

  function handleItemUpdate(updated: ItemChange) {
    setItems(prev => prev.map(i => i.id === updated.id ? { ...i, ...updated } : i))
  }

  // Realtime: keep claims in sync when other members claim/unclaim items.
  useEffect(() => {
    const sb = supabaseRef.current
    let disposed = false
    let latestMembers = 0
    const requests = new Map<string, symbol>()
    async function refreshClaim(id: string) {
      const token = Symbol()
      requests.set(id, token)
      const { data } = await sb.from('item_claims').select('*, users(id, name, avatar_url)')
        .eq('trip_id', tripId).eq('id', id).maybeSingle()
      if (disposed || requests.get(id) !== token) return
      requests.delete(id)
      if (data) handleClaimsChange({ upsert: data as Claim })
    }

    async function refreshMembers() {
      const request = ++latestMembers
      const { data } = await sb.from('trip_members').select('users(id, name, avatar_url)').eq('trip_id', tripId)
      if (disposed || request !== latestMembers || !data) return
      const crew = data.flatMap(row => row.users ? [row.users] : [])
      if (!crew.some(member => member.id === currentUserId)) {
        window.location.replace('/dashboard')
        return
      }
      setMembers(crew)
      const active = new Set(crew.map(member => member.id))
      setClaims(prev => prev.filter(c => active.has(c.user_id)))
    }

    const filter = `trip_id=eq.${tripId}`
    const channel = sb.channel(`packing-claims:${tripId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'item_claims', filter },
        payload => refreshClaim(payload.new.id))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'item_claims', filter },
        payload => refreshClaim(payload.new.id))
      // Supabase only supplies primary keys on DELETE. Match IDs locally or
      // reload this trip through RLS instead of filtering on missing trip_id.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'item_claims' },
        payload => {
          requests.delete(payload.old.id)
          setClaims(prev => prev.filter(c => c.id !== payload.old.id))
        })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'trip_members', filter }, refreshMembers)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'trip_members' }, refreshMembers)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'packing_items', filter },
        payload => {
          const item = payload.new as PackingItem
          setItems(prev => prev.some(i => i.id === item.id) ? prev : [...prev, item])
        })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'packing_items', filter },
        payload => handleItemUpdate(payload.new as PackingItem))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'packing_items' },
        payload => setItems(prev => prev.filter(item => item.id !== payload.old.id)))
      .subscribe()
    return () => { disposed = true; sb.removeChannel(channel) }
  }, [tripId, currentUserId])

  const claimsByItem = useMemo(() => {
    const map: Record<string, Claim[]> = {}
    claims.forEach(c => {
      if (!map[c.item_id]) map[c.item_id] = []
      map[c.item_id].push(c)
    })
    return map
  }, [claims])

  const isCovered = useCallback((item: PackingItem): boolean => {
    const itemClaims = claimsByItem[item.id] ?? []
    if (getItemType(item) === 'personal') {
      const confirmed = itemClaims.filter(c => c.confirmed).length
      return members.length > 0 && confirmed >= members.length
    }
    return groupCoverage(item.quantity, itemClaims).covered
  }, [claimsByItem, members.length])

  const isMine = useCallback((item: PackingItem): boolean => {
    return (claimsByItem[item.id] ?? []).some(c => c.user_id === currentUserId && (getItemType(item) !== 'personal' || c.confirmed))
  }, [claimsByItem, currentUserId])

  const passesFilter = useCallback((item: PackingItem): boolean => {
    if (!item.name.toLowerCase().includes(search.trim().toLowerCase())) return false
    if (filter === 'unclaimed') return (claimsByItem[item.id] ?? []).length === 0
    if (filter === 'needed') return getItemType(item) === 'personal' ? !isMine(item) : !isCovered(item)
    if (filter === 'mine') return isMine(item)
    if (filter === 'covered') return isCovered(item)
    return true
  }, [filter, isMine, isCovered, claimsByItem, search])

  const groupItems = useMemo(
    () => items.filter(i => getItemType(i) !== 'personal').filter(passesFilter),
    [items, passesFilter]
  )

  const personalItems = useMemo(
    () => items.filter(i => getItemType(i) === 'personal').filter(passesFilter),
    [items, passesFilter]
  )

  const groupCovered = useMemo(
    () => items.filter(i => getItemType(i) !== 'personal' && isCovered(i)).length,
    [items, isCovered]
  )
  const groupTotal = items.filter(i => getItemType(i) !== 'personal').length

  const { shared, total: personalTotal, packed: personalConfirmedByMe } = useMemo(
    () => guestKit(items, claims, currentUserId), [items, claims, currentUserId]
  )

  function categorise(list: PackingItem[]): Record<string, PackingItem[]> {
    const cats: Record<string, PackingItem[]> = {}
    list.forEach(item => {
      if (!cats[item.category]) cats[item.category] = []
      cats[item.category].push(item)
    })
    return cats
  }

  function orderedKeys(cats: Record<string, PackingItem[]>): string[] {
    return CATEGORIES.filter(c => cats[c]?.length > 0)
      .concat(Object.keys(cats).filter(c => !CATEGORIES.includes(c)))
  }

  async function regenerate() {
    setRegenerating(true)
    setRefreshError('')
    try {
      const response = await fetch(`/api/trips/${tripId}/generate-packing`, { method: 'POST' })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || 'Could not refresh packing advice.')
      }
      const { data: freshItems } = await supabase.from('packing_items').select('*')
        .eq('trip_id', tripId).order('category').order('name')
      if (!freshItems) throw new Error('Could not reload packing data. Please retry.')
      setItems(freshItems)
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : 'Could not refresh packing advice.')
    } finally {
      setRegenerating(false)
    }
  }

  // Open the inline add form for a specific category section, pre-filling the
  // (implied) category and defaulting the item type to match the active tab.
  function openAddForSection(sectionKey: string, category: string, keyPrefix: string) {
    if (addingRef.current) return
    setAddError('')
    setNewItemName('')
    setNewItemCategory(category)
    setNewItemQty(1)
    setNewItemType(keyPrefix === 'personal' ? 'personal' : 'group')
    setNewItemMultiplier('per_person')
    setAddingSection(sectionKey)
  }

  const addingRef = useRef(false)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  async function addCustomItem() {
    if (!newItemName.trim() || addingRef.current) return
    addingRef.current = true
    setAdding(true)
    setAddError('')
    try {
      const insert = {
        trip_id: tripId,
        category: newItemCategory,
        name: newItemName.trim(),
        quantity: newItemType === 'scaled' ? 1 : newItemQty,
        is_custom: true,
        weather_highlight: 'grey' as const,
        item_type: newItemType,
        scaled_multiplier: newItemType === 'scaled' ? newItemMultiplier : null,
      }
      const { data, error } = await supabase.from('packing_items').insert(insert).select().single()
      if (error || !data) throw error ?? new Error('No item saved')
      setItems(prev => prev.some(row => row.id === data.id) ? prev : [...prev, data])
      setNewItemName('')
      setNewItemQty(1)
      setNewItemType('group')
      setAddingSection(null)
    } catch { setAddError('Could not add item. Please retry.') }
    finally { addingRef.current = false; setAdding(false) }
  }

  // Subtle "+ Add item" affordance rendered at the top of each category section.
  // Collapsed: a dashed muted row. Expanded (when this section is the active one):
  // the inline add form, with the category implied by the section.
  function renderAddRow(sectionKey: string, category: string, keyPrefix: string) {
    if (addingSection !== sectionKey) {
      return (
        <button
          onClick={() => openAddForSection(sectionKey, category, keyPrefix)}
          className="w-full flex items-center justify-center gap-1.5 text-xs font-medium py-2 rounded-lg border border-dashed border-stone-300 text-stone-400 hover:border-stone-400 hover:text-stone-600 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add New Custom Item
        </button>
      )
    }
    return (
      <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3 space-y-3">
        {addError && <p role="alert">{addError}</p>}
        <input
          autoFocus
          aria-label="Custom item name"
          disabled={adding}
          value={newItemName}
          onChange={e => setNewItemName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') addCustomItem(); if (e.key === 'Escape') setAddingSection(null) }}
          placeholder={`Add to ${category}…`}
          className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none bg-white"
          onFocus={e => e.target.style.boxShadow = '0 0 0 2px #c0532a40'}
          onBlur={e => e.target.style.boxShadow = ''}
        />
        <div className="flex gap-2 flex-wrap">
          <select
            aria-label="Item type"
            value={newItemType}
            onChange={e => setNewItemType(e.target.value as ItemType)}
            className="border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none bg-white"
          >
            <option value="group">👥 Group</option>
            <option value="personal">👤 Individual</option>
            <option value="scaled">📊 Scaled</option>
          </select>
          {newItemType !== 'scaled' && (
            <div className="flex items-center gap-1 border border-stone-200 rounded-xl overflow-hidden bg-white">
              <button aria-label="Decrease custom item quantity" onClick={() => setNewItemQty(q => Math.max(1, q - 1))} className="px-3 py-2 text-stone-500 hover:bg-stone-50">−</button>
              <span className="px-2 text-sm font-medium">{newItemQty}</span>
              <button aria-label="Increase custom item quantity" onClick={() => setNewItemQty(q => q + 1)} className="px-3 py-2 text-stone-500 hover:bg-stone-50">+</button>
            </div>
          )}
        </div>
        {newItemType === 'scaled' && (
          <select
            aria-label="Quantity scaling"
            value={newItemMultiplier}
            onChange={e => setNewItemMultiplier(e.target.value as ScaledMultiplier)}
            className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none bg-white"
          >
            <option value="per_person">Per person</option>
            <option value="per_night">Per night</option>
            <option value="per_person_per_night">Per person per night</option>
          </select>
        )}
        <div className="flex gap-2">
          <button
            onClick={addCustomItem}
            disabled={!newItemName.trim() || adding}
            className="flex-1 text-sm font-medium py-2 rounded-xl text-white disabled:opacity-50"
            style={{ background: 'var(--forest)' }}
          >
            Add item
          </button>
          <button
            disabled={adding}
            onClick={() => setAddingSection(null)}
            className="px-4 text-sm text-stone-500 hover:text-stone-700"
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  function renderCategorySection(
    list: PackingItem[],
    keyPrefix: string,
    renderItem: (item: PackingItem) => React.ReactNode
  ) {
    const cats = categorise(list)
    const keys = orderedKeys(cats)
    if (keyPrefix === 'personal' && filter === 'needed') {
      const essential = (key: string) => cats[key].some(item => effectiveHighlight(item) === 'red')
      keys.sort((a, b) => Number(essential(b)) - Number(essential(a)))
    }
    if (keys.length === 0) {
      return (
        <div className="rounded-[4px] border p-6 text-center text-sm"
          style={{ background: 'var(--canvas-raised)', borderColor: 'var(--hairline)', color: 'var(--muted-text)' }}>
          {search ? 'No matching items.' : keyPrefix === 'personal' && filter === 'needed'
            ? personalTotal ? 'All your personal items are packed.' : 'No personal items yet.'
            : filter === 'mine' ? keyPrefix === 'personal' ? 'Nothing packed yet.' : 'No shared gear claimed by you yet.'
            : 'No items match this filter.'}
          {(filter !== 'all' || search) && <button className="underline ml-2" onClick={() => {setFilter('all'); setSearch('')}}>Show all</button>}
        </div>
      )
    }
    return (
      <div className="gear-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
        {keys.map((category, idx) => {
          const catItems = cats[category] ?? []
          const sectionKey = `${keyPrefix}:${category}`
          const Icon = categoryIcon(category)
          return (
            <details open key={sectionKey} className="rounded-[4px] border overflow-hidden"
              style={{ background: 'var(--canvas-raised)', borderColor: 'var(--hairline)' }}>
              <summary className="w-full flex items-center justify-between px-4 py-3 border-b cursor-pointer" style={{ borderColor: 'var(--hairline)' }}>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-data text-[11px] font-bold" style={{ color: 'var(--ember)' }}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <Icon className="w-4 h-4 shrink-0" style={{ color: 'var(--muted-text)' }} />
                  <span className="font-display text-base font-semibold truncate" style={{ color: 'var(--ink)' }}>{category}</span>
                </span>
                <span className="font-mono-data text-[10px] uppercase tracking-wider shrink-0" style={{ color: 'var(--muted-text)' }}>{catItems.length}</span>
              </summary>
              <div className="px-3 py-3 space-y-2">
                <div className="space-y-2 pr-1">
                  {catItems
                    .slice()
                    .sort(byPriority)
                    .map(renderItem)}
                </div>
                {renderAddRow(sectionKey, category, keyPrefix)}
              </div>
            </details>
          )
        })}
      </div>
    )
  }

  async function saveOffline() {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || user.id !== currentUserId) throw new Error('Your session changed. Reload and try again.')
      const response = await fetch(`/api/trips/${tripId}/weather`)
      const forecast = response.ok ? await response.json() : null
      const savedAt = new Date().toISOString()
      localStorage.setItem(`campfire:offline:${user.id}:${tripId}`, JSON.stringify({ trip: offlineTrip, items, claims, forecast, savedAt }))
      localStorage.setItem('campfire:offline:identity', user.id)
      setOfflineStatus(`Saved for offline use at ${new Date(savedAt).toLocaleString()}.`)
    } catch (error) {
      setOfflineStatus(error instanceof Error ? error.message : 'Could not save this trip.')
    }
  }

  const personal = activeTab === 'individual'
  const filters: [Filter, string][] = personal
    ? [['needed', 'To pack'], ['mine', 'Packed'], ['all', 'All']]
    : [['all', 'All'], ['needed', 'Still needed'], ['unclaimed', 'Unclaimed'], ['mine', 'I’m bringing'], ['covered', 'Covered']]

  function selectKit(next: 'group' | 'individual') {
    setActiveTab(next)
    setFilter(next === 'group' ? 'all' : 'needed')
    setSearch('')
    setAddingSection(null)
  }

  return (
    <div>
      <div className="kit-tools">
        <div className="kit-switch">
          <button onClick={() => selectKit('individual')} aria-pressed={personal}><Backpack size={17} />My kit</button>
          <button onClick={() => selectKit('group')} aria-pressed={!personal}><Users size={17} />Group kit</button>
        </div>
        <div className="kit-options">
          <button onClick={saveOffline}><Download size={16}/>Save offline</button>
          {isCreator && <button onClick={regenerate} disabled={regenerating}>
            <RefreshCw size={16} className={regenerating ? 'animate-spin' : ''} />Regenerate
          </button>}
        </div>
      </div>
      {offlineStatus && <p role="status">{offlineStatus}</p>}
      {refreshError && <p role="alert">{refreshError}</p>}
      <div className="panel kit-meter" aria-live="polite">
        {personal
          ? <CoverageMeter label="Personal gear packed" covered={personalConfirmedByMe} total={personalTotal} color="var(--ember)" />
          : <CoverageMeter label="Group kit covered" covered={groupCovered} total={groupTotal} color="var(--ember)" />}
        {personal && shared.length > 0 && <div className="shared-promises">
          <strong>Also bringing for the crew</strong>
          <ul>{shared.map(item => <li key={item.id}>{item.name} × {item.quantity}</li>)}</ul>
          <button onClick={() => {selectKit('group'); setFilter('mine')}}>Manage shared gear</button>
        </div>}
      </div>
      <div className="kit-controls">
        <label><Search size={17} /><input type="search" aria-label="Search packing list" placeholder="Search gear"
          value={search} onChange={e => setSearch(e.target.value)} /></label>
        <div className="filters">
          {filters.map(([key, title]) =>
            <button key={key} onClick={() => setFilter(key)} aria-pressed={key === filter}>{title}</button>
          )}
        </div>
      </div>
      {activeTab === 'group' && (
        <div className="mb-6">

          {groupTotal === 0 && renderAddRow('group:Extras', 'Extras', 'group')}
          {renderCategorySection(groupItems, 'group', (item) => (
            <GroupItemRow
              key={item.id}
              item={item}
              claims={claimsByItem[item.id] ?? []}
              currentUserId={currentUserId}
              tripId={tripId}
              isCreator={isCreator}
              memberCount={memberCount}
              nightCount={nightCount}
              onClaimsChange={handleClaimsChange}
              onItemUpdate={handleItemUpdate}
            />
          ))}
        </div>
      )}

      {activeTab === 'individual' && (
        <div className="mb-6">

          {personalTotal === 0 && renderAddRow('personal:Extras', 'Extras', 'personal')}
          {renderCategorySection(personalItems, 'personal', (item) => (
            <PersonalItemRow
              key={item.id}
              item={item}
              claims={claimsByItem[item.id] ?? []}
              currentUserId={currentUserId}
              tripId={tripId}
              members={members}
              isCreator={isCreator}
              onClaimsChange={handleClaimsChange}
              onItemUpdate={handleItemUpdate}
            />
          ))}
        </div>
      )}
    </div>
  )
}
