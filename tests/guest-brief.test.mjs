import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { inviteCode, travelDetails } from '../lib/trip-brief.ts'
import { guestKit } from '../lib/packing-progress.ts'

const trip = {
  meetingPoint: ' Main gate ', startDate: '2027-05-14', endDate: '2027-05-16',
  arrivalTime: '15:00', departureTime: '11:00',
}

test('invite paths, links and raw codes yield only a local code', () => {
  for (const value of ['abc_123-X', '/join/abc_123-X', ' https://campfire.example/join/abc_123-X/?share=1 ']) {
    assert.equal(inviteCode(value), 'abc_123-X')
  }
  for (const value of ['', 'not a link', '/trips/new', '../join/123', 'https://campfire.example/', '/join/foo/extra']) {
    assert.equal(inviteCode(value), null)
  }
})

test('times stay in campsite local time and can be cleared', () => {
  assert.deepEqual(travelDetails(trip).fields, {
    meeting_point: 'Main gate', arrival_time: '15:00', departure_time: '11:00',
  })
  assert.deepEqual(travelDetails({ ...trip, meetingPoint: ' ', arrivalTime: '', departureTime: '' }).fields,
    { meeting_point: null, arrival_time: null, departure_time: null })
  assert.equal(travelDetails({ ...trip, arrivalTime: '00:00' }).fields.arrival_time, '00:00')
})

test('rejects invalid input and backwards times only for same-day trips', () => {
  for (const change of [{ arrivalTime: '9:44' }, { departureTime: '24:00' }, { arrivalTime: '04:60' },
    { endDate: trip.startDate }, { meetingPoint: 'x'.repeat(161) }]) {
    assert.ok(travelDetails({ ...trip, ...change }).error)
  }
})

const item = (id, type = 'personal') => ({
  id, name: id, quantity: 3, item_type: type, weather_highlight: 'grey', priority_override: null,
})
const items = [item('Tent'), { ...item('Water'), priority_override: 'red' }, item('Stove','group'), item('Plates','scaled')]
const claim = (item_id, user_id, confirmed = true) => ({ item_id, user_id, confirmed, quantity_claimed: 2 })

test('first-time guests see their essentials even if others are packed', () => {
  const summary = guestKit(items, [claim('Tent', 'someone'), claim('Stove','someone')], 'me')
  assert.deepEqual(summary.needed.map(i => i.name), ['Water','Tent'])
  assert.deepEqual(summary.shared, [])
  assert.equal(summary.packed, 0)
})

test('counts only my confirmed personal items and lists my actual share of group gear', () => {
  const summary = guestKit(items, [claim('Tent','me'), claim('Water','me',false), claim('Plates','me'), claim('Stove','someone')], 'me')
  assert.equal(summary.total, 2)
  assert.equal(summary.packed, 1)
  assert.deepEqual(summary.needed.map(i => i.name), ['Water'])
  assert.deepEqual(summary.shared.map(i => [i.name,i.quantity]), [['Plates',2]])
})
