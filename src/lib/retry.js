//
// How Bizlog copes with Google being slow, busy or briefly unreachable. Two
// layers, both pure apart from `fetchWithRetry`'s clock, so they're tested:
//
//   1. Inside one request (fetchWithRetry): a throttled or hiccuping call is
//      tried again a few times a moment later, honouring Retry-After. This is
//      what keeps a 60-requests-a-minute Sheets quota from turning a busy
//      minute into failed entries.
//   2. Across passes (the queue helpers below): an entry that still couldn't
//      be sent is put off for longer each time and tried again by itself —
//      forever for trouble that passes (no signal, Google down, throttled),
//      a few times for trouble that needs a person (a rejected request).
//

const MAX_ATTEMPTS = 4
const MAX_TIMEOUT_ATTEMPTS = 2 // a stalled connection is already a long wait
const BASE_MS = 500
const CAP_MS = 8000
const MAX_WAIT_MS = 30000 // a longer Retry-After is left to the queue's own backoff

// Rate-limit reasons Drive reports under a 403 rather than a 429.
const RATE_LIMIT_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded']

// Whether doing a request twice leaves the same result as doing it once. Only
// those are tried again after an answer is *lost* (a timeout, a dropped
// connection, a 5xx): an append, a folder or file creation or a row delete may
// well have happened, and doing it again would double it or take a second row.
export const isIdempotent = (method = 'GET') => /^(GET|HEAD|PUT|DELETE|OPTIONS)$/i.test(method)

// Retry-After is a number of seconds or an HTTP date. Milliseconds, or null.
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const at = Date.parse(value)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

// What kind of failure an answer (or the lack of one) was:
//   'throttled' — Google said to slow down; it did nothing with the request, so
//                 trying again is safe for any method
//   'transient' — an error on Google's side or on the way there
//   'timeout'   — no answer in time
//   null        — a real answer that trying again won't change (4xx, mostly)
export function classifyFailure({ status, reasons = [], networkError = null }) {
  if (networkError) return networkError === 'timeout' ? 'timeout' : 'transient'
  if (status === 429) return 'throttled'
  if (status === 403 && reasons.some((r) => RATE_LIMIT_REASONS.includes(r))) return 'throttled'
  if ([408, 500, 502, 503, 504].includes(status)) return 'transient'
  return null
}

// `attempt` is the one that just failed, counting from 1.
export function canRetry(kind, method, attempt) {
  if (!kind) return false
  if (kind === 'throttled') return attempt < MAX_ATTEMPTS
  if (!isIdempotent(method)) return false
  return attempt < (kind === 'timeout' ? MAX_TIMEOUT_ATTEMPTS : MAX_ATTEMPTS)
}

// How long to wait before the next try: what Google asked for if it did,
// else exponential with full jitter so several devices don't come back in
// step. Null when Google asked for longer than is worth holding a request
// open for.
export function retryDelayMs(attempt, retryAfterMs = null, random = Math.random) {
  if (retryAfterMs !== null) {
    if (retryAfterMs > MAX_WAIT_MS) return null
    return retryAfterMs + Math.round(random() * 250)
  }
  return Math.max(250, Math.round(random() * Math.min(CAP_MS, BASE_MS * 2 ** (attempt - 1))))
}

async function reasonsOf(res) {
  try {
    const body = await res.json()
    return (body?.error?.errors ?? []).map((e) => e.reason).filter(Boolean)
  } catch {
    return []
  }
}

//
// Runs `send()` (one fetch, resolving to a Response) until it gets an answer
// worth keeping. A failed attempt that was a network error carries
// `err.networkError` ('timeout' or 'offline-ish' anything else) — set by the
// caller, which is the one that knows how it failed. Returns the final
// Response, ok or not; throws only the final network error.
//
export async function fetchWithRetry(
  send,
  {
    method = 'GET',
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random = Math.random,
    isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
    onRetry,
  } = {},
) {
  for (let attempt = 1; ; attempt++) {
    let res
    try {
      res = await send()
    } catch (err) {
      // Nothing to wait for when the device knows it has no connection: the
      // queue tries again when it's back.
      if (!err?.networkError || !isOnline()) throw err
      const kind = classifyFailure({ networkError: err.networkError })
      if (!canRetry(kind, method, attempt)) throw err
      const wait = retryDelayMs(attempt, null, random)
      onRetry?.({ attempt, kind, wait, reason: err.message })
      await sleep(wait)
      continue
    }
    if (res.ok) return res
    const reasons = res.status === 403 ? await reasonsOf(res.clone()) : []
    const kind = classifyFailure({ status: res.status, reasons })
    if (!canRetry(kind, method, attempt)) return res
    const wait = retryDelayMs(attempt, parseRetryAfter(res.headers?.get('Retry-After')), random)
    if (wait === null) return res
    onRetry?.({ attempt, kind, wait, reason: `status ${res.status}` })
    await sleep(wait)
  }
}

// Whether a failure is the kind that passes by itself, as opposed to one that
// needs a person. apiRequest stamps `transient` on the errors it throws.
export const isTransientError = (err) => err?.transient === true

//
// The queue's side: what to do with an entry that failed.
//
const QUEUE_BASE_MS = 30 * 1000
const QUEUE_CAP_MS = 15 * 60 * 1000
// Failures that need a person get a few automatic tries (the cause is often
// fixed in the meantime — a Sheet put back, say) and then wait to be retried
// by hand.
export const MAX_AUTO_ATTEMPTS = 5

// After `attempts` failures in a row: 30 s, 1 min, 2 min, 4 min ... 15 min.
export const queueDelayMs = (attempts) =>
  Math.min(QUEUE_CAP_MS, QUEUE_BASE_MS * 2 ** Math.max(0, attempts - 1))

// The fields to store on an entry that has just failed, so the next pass knows
// when it may try again and why it's waiting.
export function failureRecord(err, attempts, now = Date.now()) {
  return {
    attempts,
    transient: isTransientError(err),
    retryAt: new Date(now + queueDelayMs(attempts)).toISOString(),
  }
}

// Whether a failed entry is up for another try on this pass. `force` is a
// person's tap on Sync or Retry: always.
export function dueForRetry(item, { now = Date.now(), force = false } = {}) {
  if (force) return true
  if (item.retryAt && now < Date.parse(item.retryAt)) return false
  return item.transient === true || (item.attempts || 0) < MAX_AUTO_ATTEMPTS
}

// When the earliest failed entry becomes due again, in ms since the epoch, or
// null if none will by itself. The app sets a timer for it so that a failure
// recovers while it's open, not only when something else wakes it.
export function nextRetryTime(items) {
  const times = items
    .filter(
      (i) =>
        i.status === 'error' && (i.transient === true || (i.attempts || 0) < MAX_AUTO_ATTEMPTS),
    )
    .map((i) => Date.parse(i.retryAt))
    .filter((t) => !Number.isNaN(t))
  return times.length ? Math.min(...times) : null
}
