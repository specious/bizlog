//
// Whether this device's clock agrees with Google's. Every entry is stamped
// "Logged At" with the time on this device, and the IRS asks for records made
// at or near the time — a stamp from a clock that's wrong by hours or days
// undercuts that, and nothing else would ever tell the person. Google's
// responses carry the server's time in their Date header (which its APIs expose
// to browsers), so each one is a free measurement. Pure apart from the small
// listener list at the bottom, so it's tested.
//

// Beyond this, the device's clock is called wrong. Records made "at or near the
// time" don't need to-the-minute stamps, and a few minutes is what a clock
// that's merely never been synced drifts by; this flags what's actually off.
export const SKEW_WARN_MS = 5 * 60 * 1000

//
// How far this device's clock is behind the server's, in ms (negative when it's
// ahead), from one request: `sentAt` and `receivedAt` are this device's clock
// either side of it, and `serverDate` the response's Date header. The server
// stamped the response somewhere in the middle, so that's what it's compared
// with; the Date header is whole seconds, truncated, so half a second is added
// back. The error is no more than half the request's round trip. Null if the
// header is missing or unreadable.
//
export function measureSkew({ sentAt, receivedAt, serverDate }) {
  const server = Date.parse(serverDate ?? '')
  if (!Number.isFinite(server)) return null
  return server + 500 - (sentAt + receivedAt) / 2
}

//
// What to tell the person about a measured skew, or null when the clock is
// close enough. `slow` is true when the device is behind the real time.
//
export function describeSkew(skewMs, threshold = SKEW_WARN_MS) {
  if (skewMs === null || skewMs === undefined || Math.abs(skewMs) < threshold) return null
  const minutes = Math.round(Math.abs(skewMs) / 60000)
  const hours = Math.round(minutes / 60)
  const days = Math.round(hours / 24)
  const amount =
    days >= 2 ? `${days} days` : minutes >= 120 ? `${hours} hours` : `${minutes} minutes`
  return { slow: skewMs > 0, amount }
}

// --- the latest measurement, and who wants to hear about it ------------------

let latest = null
const listeners = new Set()

// Called with every response Google sends. Keeps the newest measurement and
// tells the listeners when it changes.
export function noteServerDate(sentAt, receivedAt, response) {
  const skew = measureSkew({
    sentAt,
    receivedAt,
    serverDate: response?.headers?.get?.('Date'),
  })
  if (skew === null) return
  latest = skew
  for (const listener of listeners) listener(skew)
}

export const currentSkew = () => latest

// `listener(skewMs)` is called for each new measurement; returns an unsubscribe.
export function subscribeClock(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// For tests.
export function resetClock() {
  latest = null
  listeners.clear()
}
