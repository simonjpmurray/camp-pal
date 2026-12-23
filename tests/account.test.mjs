import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { accountDestination, accountMode, accountUrl, callbackUrl, canOrganise } from '../lib/account.ts'
import { protectGuest } from '../lib/guest-access.ts'

test('only an explicitly permanent identity can create a trip', () => {
  for (const user of [null, {}, { is_anonymous: true }]) assert.equal(canOrganise(user), false)
  assert.equal(canOrganise({ is_anonymous: false }), true)
})

test('old guest save links retain upgrade mode and organisers return to their form', () => {
  assert.equal(accountMode(undefined, true), 'signup')
  assert.equal(accountMode(undefined, false), 'signin')
  assert.equal(accountMode('signin', true), 'signin')
  const url = new URL(callbackUrl('https://campfire.example', '/trips/new', true))
  assert.equal(url.pathname, '/auth/callback')
  assert.equal(url.searchParams.get('redirectTo'), '/trips/new')
  assert.equal(url.searchParams.get('password'), '1')
  assert.equal(accountUrl('signup', '/join/abc_1-A'), '/login?mode=signup&redirectTo=%2Fjoin%2Fabc_1-A')
})

test('auth redirects stay on approved CampFire pages', () => {
  for (const value of ['//example.org', '/\\example.org', '/%2fother', '/auth/callback', '/trips/new?x=1', '/join/../admin', 'https://example.org']) {
    assert.equal(accountDestination(value), '/dashboard')
  }
})

test('prevent guest replacement on membership, legacy ownership, or a failed check', async () => {
  const guest = { id: 'guest-id', is_anonymous: true }
  function client(rows) {
    return { from(table) {
      return { select() { return this }, eq(key, id) {
        assert.equal(id, guest.id)
        assert.equal(key, table === 'trips' ? 'creator_id' : 'user_id')
        return this
      }, limit() { return rows[table] || { data: [] } } }
    } }
  }
  assert.equal(await protectGuest(client({}), guest), false)
  for (const table of ['trips', 'trip_members']) {
    assert.equal(await protectGuest(client({ [table]: { data: [{}] } }), guest), true)
    assert.equal(await protectGuest(client({ [table]: { error: 'unavailable' } }), guest), true)
  }
})
