import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  SKEW_WARN_MS,
  currentSkew,
  describeSkew,
  measureSkew,
  noteServerDate,
  resetClock,
  subscribeClock,
} from '../src/lib/clock.js'

const at = (iso) => Date.parse(iso)

test('a device that agrees with the server measures as no skew, to within the rounding', () => {
  // Server time 12:00:00.4 is sent as "12:00:00" (truncated); the request took 200 ms.
  const skew = measureSkew({
    sentAt: at('2026-11-17T12:00:00.300Z'),
    receivedAt: at('2026-11-17T12:00:00.500Z'),
    serverDate: 'Tue, 17 Nov 2026 12:00:00 GMT',
  })
  assert.ok(Math.abs(skew) <= 600, `skew was ${skew}`)
})

test('a device an hour slow is measured as an hour behind', () => {
  const skew = measureSkew({
    sentAt: at('2026-11-17T11:00:00.000Z'),
    receivedAt: at('2026-11-17T11:00:00.200Z'),
    serverDate: 'Tue, 17 Nov 2026 12:00:00 GMT',
  })
  assert.ok(Math.abs(skew - 3600000) <= 700)
})

test('a device a day fast is measured as negative', () => {
  const skew = measureSkew({
    sentAt: at('2026-11-18T12:00:00.000Z'),
    receivedAt: at('2026-11-18T12:00:00.100Z'),
    serverDate: 'Tue, 17 Nov 2026 12:00:00 GMT',
  })
  assert.ok(skew < -86400000 + 1000)
})

test('a missing or unreadable Date header measures nothing', () => {
  assert.equal(measureSkew({ sentAt: 1, receivedAt: 2, serverDate: undefined }), null)
  assert.equal(measureSkew({ sentAt: 1, receivedAt: 2, serverDate: 'whenever' }), null)
})

test('a few minutes’ drift is left alone; five or more is called out', () => {
  assert.equal(describeSkew(4 * 60 * 1000), null)
  assert.equal(describeSkew(-4 * 60 * 1000), null)
  assert.equal(describeSkew(SKEW_WARN_MS - 1), null)
  assert.deepEqual(describeSkew(SKEW_WARN_MS), { slow: true, amount: '5 minutes' })
  assert.deepEqual(describeSkew(-12 * 60 * 1000), { slow: false, amount: '12 minutes' })
})

test('the size of the skew is put in the right unit', () => {
  assert.equal(describeSkew(90 * 60 * 1000).amount, '90 minutes')
  assert.equal(describeSkew(3 * 3600 * 1000).amount, '3 hours')
  assert.equal(describeSkew(-3 * 86400 * 1000).amount, '3 days')
  assert.equal(describeSkew(null), null)
})

beforeEach(() => resetClock())

const response = (date) => ({ headers: { get: (name) => (name === 'Date' ? date : null) } })

test('each response is a measurement: the latest is kept and listeners hear it', () => {
  const heard = []
  const stop = subscribeClock((skew) => heard.push(skew))
  const now = Date.now()
  noteServerDate(now - 100, now, response(new Date(now + 3600000).toUTCString()))
  assert.equal(heard.length, 1)
  assert.ok(Math.abs(currentSkew() - 3600000) < 1500)
  stop()
  noteServerDate(now - 100, now, response(new Date(now).toUTCString()))
  assert.equal(heard.length, 1, 'an unsubscribed listener hears nothing more')
})

test('a response with no usable Date changes nothing', () => {
  const heard = []
  subscribeClock((s) => heard.push(s))
  noteServerDate(1, 2, response(null))
  noteServerDate(1, 2, undefined)
  assert.equal(currentSkew(), null)
  assert.equal(heard.length, 0)
})
