export function groupCoverage(required: number, claims: ReadonlyArray<{ quantity_claimed: number }>) {
  const claimed = claims.reduce((total, claim) => total + claim.quantity_claimed, 0)
  return { claimed, remaining: Math.max(0, required - claimed), covered: claimed >= required, unclaimed: claims.length === 0 }
}

type Item = {
  id: string
  name: string
  quantity: number
  item_type: string
  weather_highlight: 'red' | 'yellow' | 'grey'
  priority_override: 'red' | 'yellow' | 'grey' | null
}

type Claim = { item_id: string; user_id: string; confirmed: boolean; quantity_claimed: number }

export function byPriority(a: Item, b: Item) {
  const rank = { red: 0, yellow: 1, grey: 2 }
  return rank[a.priority_override ?? a.weather_highlight] - rank[b.priority_override ?? b.weather_highlight]
    || a.name.localeCompare(b.name, 'en')
}

// A group claim is a promise to bring a quantity, not a personal packing check.
export function guestKit<T extends Item>(items: T[], claims: Claim[], guest: string) {
  const own = new Map(claims.filter(c => c.user_id === guest).map(c => [c.item_id, c]))
  const personal = items.filter(i => i.item_type === 'personal')
  const needed = personal.filter(i => !own.get(i.id)?.confirmed).sort(byPriority)
  const shared = items.flatMap(i => {
    const claim = own.get(i.id)
    return claim && i.item_type !== 'personal' ? [{ ...i, quantity: claim.quantity_claimed }] : []
  }).sort(byPriority)
  return { needed, shared, total: personal.length, packed: personal.length - needed.length }
}
