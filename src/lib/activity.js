import { createSignal } from 'solid-js'
import { set, del, keys, entries, clear, createStore } from 'idb-keyval'

//
// A running record of what the app has been doing behind the screen —
// sync passes, uploads, sign-in trouble — kept on the device so that
// "why hasn't this synced?" has an answer that doesn't depend on someone
// having a debugger attached. Shown in ActivityPanel, per entry in
// EntryDetail, and copied into the report a person can send along.
//
// Its own IndexedDB database rather than a second store in the outbox's:
// a database's stores are fixed when it's created, and the outbox's
// already exists on every phone that has used the app.
//
// Never put tokens, file contents or anything else sensitive in an
// event; messages are meant to be read aloud to whoever is helping.
//
const store = createStore('bizlog-activity', 'events')
const MAX_EVENTS = 300
const PRUNE_EVERY = 25

let counter = 0

// Bumped after every write, so a view of the log can re-read it.
const [activityTick, setActivityTick] = createSignal(0)
export { activityTick }

async function prune() {
  const all = (await keys(store)).sort()
  await Promise.all(
    all.slice(0, Math.max(0, all.length - MAX_EVENTS)).map((key) => del(key, store)),
  )
}

// level: 'info' | 'warn' | 'error'. `entryId` ties an event to one outbox
// entry. Never throws — failing to log must not break what's being logged.
export async function logActivity(level, message, { entryId = null } = {}) {
  const at = new Date().toISOString()
  // Sorts by time; the counter keeps two events in the same millisecond in order.
  const id = `${at}-${(counter++).toString(36).padStart(4, '0')}`
  try {
    await set(id, { id, at, level, message, entryId }, store)
    if (counter % PRUNE_EVERY === 0) await prune()
    setActivityTick((n) => n + 1)
  } catch {
    // Storage unavailable or full — nothing useful to do about it here.
  }
}

// Newest first.
export async function listActivity({ entryId = null, limit = 200 } = {}) {
  try {
    const events = (await entries(store)).map(([, value]) => value)
    return events
      .filter((event) => !entryId || event.entryId === entryId)
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .slice(0, limit)
  } catch {
    return []
  }
}

export async function clearActivity() {
  try {
    await clear(store)
    setActivityTick((n) => n + 1)
  } catch {
    // As above.
  }
}
