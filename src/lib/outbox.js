import { get, set, del, entries, createStore } from 'idb-keyval'
import { makeId, shortId } from './id.js'
import { uploadEvidence, appendRow } from './google-api.js'
import { buildExpenseRow, buildMileageRow, buildEvidenceFilename } from './entry-format.js'

//
// Every logged entry lands here first as a small local record, then gets
// synced to Google. Logging itself never touches the network — you can
// log a purchase standing in a parking garage with no signal, and it'll
// go out the next time the app is online. Each entry is its own
// IndexedDB record (keyed by id), not one big JSON blob, so concurrent
// reads/writes to different entries can never clobber each other.
//
// Synced entries stick around (capped, see MAX_SYNCED_HISTORY) instead
// of disappearing, so the home screen can show a real "yes, that saved"
// trail rather than a queue that goes silent the moment it empties.
//
const idbStore = createStore('bizlog-db', 'log')
const MAX_SYNCED_HISTORY = 50
const MAX_AUTO_RETRY_ATTEMPTS = 5

function keyFor(id) {
  return `entry:${id}`
}

//
// Queues a new expense or trip for syncing. Returns immediately — the
// network call happens later, in syncOutbox. entry is { businessId,
// type: 'expense' | 'mileage', fields, photo }.
//
export async function enqueueEntry(entry) {
  const item = {
    id: makeId(),
    status: 'pending',
    error: null,
    attempts: 0,
    createdAt: new Date().toISOString(),
    syncedAt: null,
    ...entry,
  }
  await set(keyFor(item.id), item, idbStore)
  return item
}

// All local entries (pending, syncing, error, and recently synced), newest first.
export async function listEntries() {
  const all = await entries(idbStore)
  return all.map(([, value]) => value).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
}

async function patchEntry(id, patch) {
  const current = await get(keyFor(id), idbStore)
  if (!current) return null
  const next = { ...current, ...patch }
  await set(keyFor(id), next, idbStore)
  return next
}

/** Resets a failed entry to pending so the next sync pass picks it up. */
export async function retryEntry(id) {
  await patchEntry(id, { status: 'pending', error: null })
}

/** Removes every local entry tied to a business — call this after deleting the business itself. */
export async function deleteEntriesForBusiness(businessId) {
  const all = await listEntries()
  await Promise.all(
    all
      .filter((item) => item.businessId === businessId)
      .map((item) => del(keyFor(item.id), idbStore)),
  )
}

async function pruneSyncedHistory() {
  const all = await listEntries()
  const overflow = all.filter((item) => item.status === 'synced').slice(MAX_SYNCED_HISTORY)
  await Promise.all(overflow.map((item) => del(keyFor(item.id), idbStore)))
}

async function syncOne(item, business) {
  let evidenceUrl = null
  if (item.photo) {
    const filename = buildEvidenceFilename(item, item.photo)
    const uploaded = await uploadEvidence(business.receiptsFolderId, item.photo, filename)
    evidenceUrl = uploaded.webViewLink
  }
  // "Logged At" is when the user actually tapped Save (item.createdAt,
  // set at enqueue time), not when the sync happened to reach Google.
  // Those two can differ by hours if the phone was offline — using the
  // sync timestamp instead would mean an expense logged contemporaneously
  // in a parking garage with no signal gets recorded as if it were typed
  // in hours later, undermining the exact thing this timestamp exists to
  // show.
  const row =
    item.type === 'expense'
      ? buildExpenseRow(item.fields, evidenceUrl, shortId(item.id), item.createdAt)
      : buildMileageRow(item.fields, evidenceUrl, shortId(item.id), item.createdAt)
  await appendRow(business.spreadsheetId, item.type === 'expense' ? 'Expenses' : 'Mileage', row)
}

//
// Pushes every entry that's due for syncing, one at a time — Sheets and
// Drive are happier with sequential writes from a single user than a
// burst of parallel ones, and it keeps error attribution simple (if
// entry 3 fails, entries 1 and 2 already made it).
//
// By default, entries that have already failed MAX_AUTO_RETRY_ATTEMPTS
// times are skipped, so a background sync (triggered by the 'online'
// event, say) can't get stuck hammering a permanently-broken entry.
// Pass { force: true } — wired to an explicit user tap — to retry those
// anyway.
//
async function runSync(businesses, options) {
  const { force = false, onProgress } = options
  const all = await listEntries()
  const due = all.filter((item) => {
    if (item.status === 'synced' || item.status === 'syncing') return false
    if (item.status === 'error' && !force && item.attempts >= MAX_AUTO_RETRY_ATTEMPTS) return false
    return true
  })

  let synced = 0
  let failed = 0

  for (const item of due) {
    const business = businesses.find((b) => b.id === item.businessId)
    if (!business) {
      await patchEntry(item.id, {
        status: 'error',
        error: 'That business was removed from configuration',
      })
      failed++
      continue
    }

    await patchEntry(item.id, { status: 'syncing' })
    onProgress?.()

    try {
      await syncOne(item, business)
      // The photo is dropped from the local record once it's safely in
      // Drive. Synced records are kept (up to MAX_SYNCED_HISTORY) purely
      // as a lightweight activity trail, and nothing reads their photo —
      // retaining the blob would just leave tens of megabytes of
      // already-uploaded receipts sitting in IndexedDB.
      await patchEntry(item.id, {
        status: 'synced',
        error: null,
        syncedAt: new Date().toISOString(),
        photo: null,
      })
      synced++
    } catch (err) {
      await patchEntry(item.id, {
        status: 'error',
        error: String(err?.message || err),
        attempts: (item.attempts || 0) + 1,
      })
      failed++
    }
    onProgress?.()
  }

  if (synced > 0) await pruneSyncedHistory()

  return { synced, failed }
}

//
// App.jsx calls this from several independent, uncoordinated triggers —
// the 'online' event, right after every log, a manual sync-badge tap,
// each entry's own Retry button. Without serialization, two overlapping
// calls would each take their own listEntries() snapshot, both see the
// same 'pending' item, and both sync it — a duplicate row in the Sheet
// and a duplicate photo upload, silently. Chaining every call onto one
// promise guarantees strict one-at-a-time execution regardless of how
// many triggers fire close together, while still giving each caller its
// own accurate result. The `.catch(() => {})` on the link kept for
// chaining (as opposed to the `run` promise returned to the caller)
// exists so one run's failure doesn't wedge the chain for every run
// after it — .then with no rejection handler would otherwise propagate
// that rejection forever.
//
let syncChain = Promise.resolve()

export function syncOutbox(businesses, options = {}) {
  const run = syncChain.then(
    () => runSync(businesses, options),
    () => runSync(businesses, options),
  )
  syncChain = run.catch(() => {})
  return run
}
