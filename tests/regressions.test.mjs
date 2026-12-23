import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { groupCoverage } from '../lib/packing-progress.ts'
import { mergeMessages } from '../lib/chat-messages.ts'

test('partial group claims remain needed but are no longer unclaimed', () => {
  assert.deepEqual(groupCoverage(3, [{ quantity_claimed: 1 }]), { claimed: 1, remaining: 2, covered: false, unclaimed: false })
  assert.equal(groupCoverage(3, [{ quantity_claimed: 1 }, { quantity_claimed: 2 }]).covered, true)
})

test('realtime and confirmed messages are deduplicated and chronological', () => {
  const messages = mergeMessages([{ id: '120', created_at: '2026-01-02' }], [
    { id: '119', created_at: '2026-01-01' }, { id: '120', created_at: '2026-01-02' },
  ])
  assert.deepEqual(messages.map(m => m.id), ['119', '120'])
})

test('120 chronological messages reconcile without duplicates at the page boundary', () => {
  const all = Array.from({ length: 120 }, (_, i) => ({ id: String(i).padStart(3, '0'), created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }))
  const newest = all.slice(20)
  const combined = mergeMessages(newest, [...all.slice(0, 20), newest[99]])
  assert.equal(combined.length, 120)
  assert.equal(combined.at(-1).id, '119')
  assert.equal(combined[0].id, '000')
})
