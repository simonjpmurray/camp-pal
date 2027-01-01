import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliverPush, validPushSubscription } from '../lib/push-validation.ts'
import { revokeDevicePush, savePushSubscription } from '../lib/push.ts'
const keys = { p256dh: 'B' + 'a'.repeat(86), auth: 'b'.repeat(22) }
const device = { endpoint: 'https://fcm.googleapis.com/x', keys }

test('delivery rejects unsafe legacy destinations before contacting any sender', async () => {
  const calls = []
  const send = async d => calls.push(d)
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://localhost/x',
    'https://fcm.googleapis.com.evil.test/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:444/x',
    'https://[::1]/x', 'https://169.254.169.254/x', 'https://10.0.0.1/x']) {
    assert.equal(await deliverPush({ endpoint, keys }, send), 'invalid')
  }
  assert.equal(validPushSubscription({ ...device, keys: {} }), false)
  assert.equal(await deliverPush(device, send), 'sent')
  assert.deepEqual(calls, [device])
})

test('expired devices are distinguished from redirects and transient failures', async () => {
  let calls = 0
  for (const statusCode of [301, 307, 503]) {
    await assert.rejects(deliverPush(device, async () => {
      calls++
      throw Object.assign(new Error('rejected'), { statusCode, location: 'https://127.0.0.1/' })
    }))
  }
  assert.equal(calls, 3)
  assert.equal(await deliverPush(device, async () => { throw { statusCode: 410 } }), 'expired')
})

test('registration and logout failures are visible and device cleanup occurs in order', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }))
  await assert.rejects(savePushSubscription({ toJSON: () => device }), /Could not save/)
  const events = []
  const sub = { ...device, unsubscribe: async () => { events.push('unsubscribe'); return true } }
  const reg = { pushManager: { getSubscription: async () => sub },
    getNotifications: async () => [{ close: () => events.push('close') }] }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg } })
  t.after(() => { delete navigator.serviceWorker })
  await assert.rejects(revokeDevicePush(), /Could not disable/)
  assert.deepEqual(events, [])
  globalThis.fetch.mock.mockImplementation(async (path, options) => {
    assert.equal(path, '/api/push/subscribe')
    assert.deepEqual(JSON.parse(options.body), { endpoint: device.endpoint })
    events.push(options.method)
    return { ok: true }
  })
  await revokeDevicePush()
  assert.deepEqual(events, ['DELETE', 'unsubscribe', 'close'])
})
