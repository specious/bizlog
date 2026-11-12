import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canRetry,
  classifyFailure,
  dueForRetry,
  failureRecord,
  fetchWithRetry,
  isIdempotent,
  nextRetryTime,
  parseRetryAfter,
  queueDelayMs,
  retryDelayMs,
} from '../src/lib/retry.js'

const response = (status, { headers = {}, body = '' } = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name] ?? null },
  clone() {
    return this
  },
  json: async () => JSON.parse(body),
})

test('Retry-After is read as seconds or as a date', () => {
  assert.equal(parseRetryAfter('3'), 3000)
  assert.equal(parseRetryAfter('0'), 0)
  assert.equal(
    parseRetryAfter('Wed, 11 Nov 2026 10:00:10 GMT', Date.parse('2026-11-11T10:00:00Z')),
    10000,
  )
  assert.equal(
    parseRetryAfter('Wed, 11 Nov 2026 09:00:00 GMT', Date.parse('2026-11-11T10:00:00Z')),
    0,
  )
  assert.equal(parseRetryAfter(null), null)
  assert.equal(parseRetryAfter('soon'), null)
})

test('failures are told apart by what they say about the request', () => {
  assert.equal(classifyFailure({ status: 429 }), 'throttled')
  assert.equal(classifyFailure({ status: 403, reasons: ['userRateLimitExceeded'] }), 'throttled')
  assert.equal(classifyFailure({ status: 403, reasons: ['forbidden'] }), null)
  assert.equal(classifyFailure({ status: 403, reasons: ['storageQuotaExceeded'] }), null)
  assert.equal(classifyFailure({ status: 503 }), 'transient')
  assert.equal(classifyFailure({ status: 404 }), null)
  assert.equal(classifyFailure({ status: 400 }), null)
  assert.equal(classifyFailure({ networkError: 'timeout' }), 'timeout')
  assert.equal(classifyFailure({ networkError: 'network' }), 'transient')
})

test('a request whose answer was lost is only repeated if repeating it is harmless', () => {
  assert.equal(isIdempotent('GET'), true)
  assert.equal(isIdempotent('PUT'), true)
  assert.equal(isIdempotent('POST'), false)
  assert.equal(isIdempotent('PATCH'), false)
  assert.equal(canRetry('transient', 'GET', 1), true)
  assert.equal(canRetry('transient', 'POST', 1), false, 'an append may have gone through')
  assert.equal(canRetry('throttled', 'POST', 1), true, 'a throttled call did nothing')
  assert.equal(canRetry('timeout', 'GET', 1), true)
  assert.equal(canRetry('timeout', 'GET', 2), false, 'a stalled connection is retried once')
  assert.equal(canRetry('transient', 'GET', 4), false)
  assert.equal(canRetry(null, 'GET', 1), false)
})

test('the wait honours Retry-After, else grows with jitter, and gives up on a very long one', () => {
  assert.equal(
    retryDelayMs(1, 2000, () => 0),
    2000,
  )
  assert.equal(retryDelayMs(1, 45000), null)
  assert.equal(
    retryDelayMs(1, null, () => 1),
    500,
  )
  assert.equal(
    retryDelayMs(2, null, () => 1),
    1000,
  )
  assert.equal(
    retryDelayMs(3, null, () => 1),
    2000,
  )
  assert.equal(
    retryDelayMs(9, null, () => 1),
    8000,
    'capped',
  )
  assert.equal(
    retryDelayMs(1, null, () => 0),
    250,
    'never a hot loop',
  )
})

function harness(answers, options = {}) {
  const waits = []
  let calls = 0
  const send = async () => {
    const next = answers[calls++]
    if (next instanceof Error) throw next
    return next
  }
  const run = () =>
    fetchWithRetry(send, {
      sleep: async (ms) => waits.push(ms),
      random: () => 1,
      isOnline: () => true,
      ...options,
    })
  return { run, waits, calls: () => calls }
}

test('a throttled request is tried again after the time Google asked for, and succeeds', async () => {
  const h = harness([response(429, { headers: { 'Retry-After': '2' } }), response(200)], {
    method: 'POST',
  })
  const res = await h.run()
  assert.equal(res.status, 200)
  assert.equal(h.calls(), 2)
  assert.deepEqual(h.waits, [2250])
})

test('gives up after the attempts are used and hands back the last answer', async () => {
  const h = harness([response(503), response(503), response(503), response(503), response(200)])
  const res = await h.run()
  assert.equal(res.status, 503)
  assert.equal(h.calls(), 4)
})

test('a 4xx is returned straight away, never retried', async () => {
  const h = harness([response(404), response(200)])
  assert.equal((await h.run()).status, 404)
  assert.equal(h.calls(), 1)
})

test('a 401 is left to the caller, which refreshes the token', async () => {
  const h = harness([response(401), response(200)])
  assert.equal((await h.run()).status, 401)
  assert.equal(h.calls(), 1)
})

test('a 5xx on a POST is not repeated — the append may already be in the Sheet', async () => {
  const h = harness([response(500), response(200)], { method: 'POST' })
  assert.equal((await h.run()).status, 500)
  assert.equal(h.calls(), 1)
})

test('a 403 that is a rate limit is retried; any other 403 is not', async () => {
  const limited = harness(
    [
      response(403, { body: '{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}' }),
      response(200),
    ],
    { method: 'POST' },
  )
  assert.equal((await limited.run()).status, 200)
  const denied = harness([
    response(403, { body: '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}' }),
    response(200),
  ])
  assert.equal((await denied.run()).status, 403)
  assert.equal(denied.calls(), 1)
})

test('a dropped connection on a read is retried; on a write it is thrown', async () => {
  const drop = () => Object.assign(new TypeError('Failed to fetch'), { networkError: 'network' })
  const read = harness([drop(), response(200)])
  assert.equal((await read.run()).status, 200)
  const write = harness([drop(), response(200)], { method: 'POST' })
  await assert.rejects(write.run(), /Failed to fetch/)
  assert.equal(write.calls(), 1)
})

test('with no connection there is nothing to wait for', async () => {
  const drop = Object.assign(new TypeError('Failed to fetch'), { networkError: 'network' })
  const h = harness([drop, response(200)], { isOnline: () => false })
  await assert.rejects(h.run(), /Failed to fetch/)
  assert.equal(h.calls(), 1)
})

test('errors that are not network errors pass straight through', async () => {
  const h = harness([new Error('sign-in-required'), response(200)])
  await assert.rejects(h.run(), /sign-in-required/)
  assert.equal(h.calls(), 1)
})

// --- the queue ---------------------------------------------------------------

test('an entry that keeps failing waits longer each time, up to fifteen minutes', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 20].map(queueDelayMs),
    [30e3, 60e3, 120e3, 240e3, 480e3, 900e3, 900e3, 900e3, 900e3],
  )
})

test('trouble that passes is retried forever; trouble that needs a person, five times', () => {
  const now = Date.parse('2026-11-11T10:00:00Z')
  const later = now + 60 * 60 * 1000
  const transient = { status: 'error', ...failureRecord({ transient: true }, 40, now) }
  const rejected = { status: 'error', ...failureRecord({}, 5, now) }
  assert.equal(dueForRetry(transient, { now: later }), true)
  assert.equal(dueForRetry(rejected, { now: later }), false)
  assert.equal(dueForRetry(rejected, { now: later, force: true }), true)
  assert.equal(dueForRetry({ ...rejected, attempts: 4 }, { now: later }), true)
})

test('an entry is not retried before its time, except when a person says so', () => {
  const now = Date.parse('2026-11-11T10:00:00Z')
  const item = { status: 'error', ...failureRecord({ transient: true }, 1, now) }
  assert.equal(dueForRetry(item, { now: now + 10e3 }), false)
  assert.equal(dueForRetry(item, { now: now + 31e3 }), true)
  assert.equal(dueForRetry(item, { now: now + 10e3, force: true }), true)
})

test('an entry from before backoff existed (no retryAt) is due as it always was', () => {
  assert.equal(dueForRetry({ status: 'error', attempts: 2 }), true)
  assert.equal(dueForRetry({ status: 'error', attempts: 5 }), false)
})

test('the next wake-up is the earliest failed entry that will retry by itself', () => {
  const now = Date.parse('2026-11-11T10:00:00Z')
  const a = { status: 'error', ...failureRecord({ transient: true }, 3, now) } // +120 s
  const b = { status: 'error', ...failureRecord({ transient: true }, 1, now) } // +30 s
  const stuck = { status: 'error', ...failureRecord({}, 5, now) }
  const fine = { status: 'synced' }
  assert.equal(nextRetryTime([a, b, stuck, fine]), now + 30e3)
  assert.equal(nextRetryTime([stuck, fine]), null)
  assert.equal(nextRetryTime([]), null)
})
