import { get, set, del, entries, createStore } from 'idb-keyval'
import { makeId, shortId } from './id.js'
import { appendRow } from './google-api.js'
import { findLedgerEntry } from './ledger.js'
import { evidenceFolderId, uploadEvidenceSet } from './evidence.js'
import { describeAttachments } from './thumbnails.js'
import { buildExpenseRow, buildMileageRow } from './entry-format.js'
import { logActivity } from './activity.js'
import { lowerFirst } from './sync-status.js'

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
// Without the Web Locks API there's no way to tell an entry another tab is
// syncing from one a closed tab abandoned, so only an old claim is taken
// over. Generous: a big upload on a weak connection is legitimately slow.
const STALE_SYNC_MS = 10 * 60 * 1000

function keyFor(id) {
  return `entry:${id}`
}

//
// Queues a new expense or trip for syncing. Returns immediately — the
// network call happens later, in syncOutbox. entry is { businessId,
// type: 'expense' | 'mileage', fields, files }, where files is an array of
// File (possibly empty).
//
export async function enqueueEntry(entry) {
  const item = {
    id: makeId(),
    status: 'pending',
    error: null,
    attempts: 0,
    createdAt: new Date().toISOString(),
    syncedAt: null,
    // Name, size, type and a small thumbnail per file. Unlike `files`,
    // this survives syncing, so the home screen can still show what was
    // attached (and how many) after the files themselves are gone.
    attachments: await describeAttachments(entry.files || []),
    ...entry,
  }
  await set(keyFor(item.id), item, idbStore)
  logActivity('info', `Saved on this device — ${entryLabel(item)}${fileNote(item)}`, {
    entryId: item.id,
  })
  return item
}

// What an entry is called in the activity log.
function entryLabel(item) {
  return item.type === 'expense' ? item.fields.vendor : `${item.fields.from} → ${item.fields.to}`
}

function fileNote(item) {
  const n = item.attachments?.length || 0
  return n ? ` (${n} ${n === 1 ? 'file' : 'files'})` : ''
}

export async function getEntry(id) {
  return get(keyFor(id), idbStore)
}

// All local entries (pending, syncing, error, and recently synced), newest first.
export async function listEntries() {
  const all = await entries(idbStore)
  return all.map(([, value]) => value).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
}

// Merge fields into a stored entry. Returns the result, or null if the
// entry is gone (deleted while something was still working on it).
export async function patchEntry(id, patch) {
  const current = await get(keyFor(id), idbStore)
  if (!current) return null
  const next = { ...current, ...patch }
  await set(keyFor(id), next, idbStore)
  return next
}

/** Resets a failed entry to pending so the next sync pass picks it up. */
export async function retryEntry(id) {
  await patchEntry(id, { status: 'pending', error: null, errorStage: null })
  logActivity('info', 'Retry requested', { entryId: id })
}

// Puts every failed entry back in line — the "Retry all" button.
export async function retryAllFailed() {
  const failed = (await listEntries()).filter((item) => item.status === 'error')
  await Promise.all(failed.map((item) => retryEntry(item.id)))
  return failed.length
}

//
// Changing an entry that hasn't reached the Sheet yet. Only its local
// record changes — there is nothing elsewhere to keep in step — and it goes
// back to pending with a clean slate, since whatever stopped it before may
// well have been the thing just fixed. `files`, when given, replaces the
// entry's files wholesale (the edit form starts from the current ones);
// leave it out to keep them.
//
export async function updateQueuedEntry(id, { fields, files }) {
  const attachments = files ? await describeAttachments(files) : undefined
  // Read-check-write straight after the slow part above, so an entry that
  // began syncing in the meantime is caught rather than half-overwritten.
  const current = await get(keyFor(id), idbStore)
  if (!current) throw new Error('This entry is no longer on this device')
  if (current.status === 'synced') throw new Error('This entry has already synced')
  if (current.status === 'syncing') {
    throw new Error("It's syncing right now — try again in a moment")
  }
  const next = {
    ...current,
    fields,
    status: 'pending',
    error: null,
    errorStage: null,
    attempts: 0,
    ...(files ? { files, photo: null, attachments } : {}),
  }
  await set(keyFor(id), next, idbStore)
  logActivity('info', `Edited before syncing — ${entryLabel(next)}`, { entryId: id })
  return next
}

// Drops an entry's local record. For an entry that never synced this
// discards it; for a synced one it's only the housekeeping after its row
// has been deleted from the Sheet.
export async function deleteQueuedEntry(id) {
  const current = await get(keyFor(id), idbStore)
  await del(keyFor(id), idbStore)
  if (current) logActivity('info', `Removed from this device — ${entryLabel(current)}`)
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

//
// `note(stage)` records where the entry has got to ("Uploading 2 files",
// "Adding to the Sheet"), so a failure — and the entry's page while it's
// working — can say what it was doing rather than just that it stopped.
//
async function syncOne(item, business, note) {
  // Records queued before an entry could have several attachments hold
  // one `photo` instead of a `files` array — still sitting in IndexedDB
  // on any phone that hasn't synced since the update, so still read here.
  const files = item.files ?? (item.photo ? [item.photo] : [])
  const log = (level, message) => logActivity(level, message, { entryId: item.id })

  // A previous attempt that got as far as uploading but then failed (the
  // Sheets append, say) already has its link; uploading again would just
  // leave duplicates in Drive.
  let evidenceUrl = item.evidenceUrl || null
  if (evidenceUrl) {
    log('info', 'Files were already uploaded on an earlier attempt')
  } else if (files.length > 0) {
    const noun = files.length === 1 ? 'file' : 'files'
    await note(`Uploading ${files.length} ${noun}`)
    await log('info', `Uploading ${files.length} ${noun} to Drive`)
    evidenceUrl = await uploadEvidenceSet(evidenceFolderId(business, item.type), item, files, {
      resume: item.uploadProgress,
      onProgress: (uploadProgress) => {
        if (files.length > 1) log('info', `Uploaded ${uploadProgress.done} of ${files.length}`)
        return patchEntry(item.id, { uploadProgress })
      },
    })
    await patchEntry(item.id, { evidenceUrl })
    await log('info', 'Files are in Drive')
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
  // Sending is at-least-once: an attempt can reach the Sheet and still look
  // like a failure (the response was lost, or the page died before the
  // entry was marked synced), and the next attempt would then add the row a
  // second time. The row carries the entry's ID, so on any attempt after
  // the first, look for it before adding it.
  if (item.lastAttemptAt || item.attempts > 0) {
    await note('Checking whether the row is already in your Sheet')
    if (await findLedgerEntry(business, item.type, shortId(item.id))) {
      await log('info', 'The row was already in your Sheet — not adding it again')
      return
    }
  }
  await note('Adding the row to your Sheet')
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
// An entry marked 'syncing' that this pass finds was left that way by a
// page that went away mid-sync (the tab was closed, the phone locked, the
// browser killed it). Leaving it alone would strand it forever — nothing
// would ever pick it up again — so it's taken over. That's only safe
// because passes are serialized across tabs (see withSyncLock); where that
// isn't possible, only a claim old enough to be abandoned is taken.
//
function isAbandoned(item) {
  if (hasLocks()) return true
  return Date.now() - Date.parse(item.syncStartedAt || 0) > STALE_SYNC_MS
}

async function runSync(businesses, options) {
  const { force = false, onProgress, trigger = 'manual' } = options
  const all = await listEntries()
  const due = all.filter((item) => {
    if (item.status === 'synced') return false
    if (item.status === 'syncing') return isAbandoned(item)
    if (item.status === 'error' && !force && item.attempts >= MAX_AUTO_RETRY_ATTEMPTS) return false
    return true
  })

  let synced = 0
  let failed = 0

  if (due.length > 0) {
    await logActivity('info', `Sync started (${trigger}) — ${due.length} to send`)
  }

  for (const queued of due) {
    // Re-read: the snapshot above can be stale by now (an earlier entry in
    // this pass may have taken a while, and the person may have edited,
    // discarded or retried this one meanwhile).
    const item = await get(keyFor(queued.id), idbStore)
    if (!item || item.status === 'synced') continue
    if (item.status === 'syncing' && !isAbandoned(item)) continue

    const business = businesses.find((b) => b.id === item.businessId)
    const log = (level, message) => logActivity(level, message, { entryId: item.id })
    if (!business) {
      await patchEntry(item.id, {
        status: 'error',
        error: 'That business was removed from configuration',
      })
      await log('error', `${entryLabel(item)}: that business was removed from configuration`)
      failed++
      continue
    }

    if (item.status === 'syncing') {
      await log('warn', `${entryLabel(item)}: an earlier sync was interrupted — resuming`)
    }
    let stage = 'Starting'
    const note = async (text) => {
      stage = text
      await patchEntry(item.id, { stage: text })
    }
    await patchEntry(item.id, {
      status: 'syncing',
      syncStartedAt: new Date().toISOString(),
      lastAttemptAt: new Date().toISOString(),
      stage,
    })
    onProgress?.()

    try {
      await syncOne(item, business, note)
      // The files are dropped from the local record once they're safely
      // in Drive. Synced records are kept (up to MAX_SYNCED_HISTORY)
      // purely as a lightweight activity trail, and nothing reads their
      // attachments — retaining the blobs would just leave tens of
      // megabytes of already-uploaded receipts sitting in IndexedDB.
      await patchEntry(item.id, {
        status: 'synced',
        error: null,
        errorStage: null,
        stage: null,
        syncedAt: new Date().toISOString(),
        files: [],
        photo: null,
        uploadProgress: null,
      })
      await log('info', `${entryLabel(item)}: synced to your Sheet`)
      synced++
    } catch (err) {
      const message = String(err?.message || err)
      await patchEntry(item.id, {
        status: 'error',
        error: message,
        errorStage: stage,
        stage: null,
        attempts: (item.attempts || 0) + 1,
      })
      await log('error', `${entryLabel(item)}: failed while ${lowerFirst(stage)} — ${message}`)
      failed++
    }
    onProgress?.()
  }

  if (synced > 0) await pruneSyncedHistory()
  if (due.length > 0) {
    await logActivity(failed ? 'warn' : 'info', `Sync finished — ${synced} sent, ${failed} failed`)
  }

  return { synced, failed }
}

//
// A second open tab (or the installed app plus a browser tab) would
// otherwise run its own pass concurrently and double-send — the chain below
// only serializes within one page. A Web Lock held for the length of a
// pass serializes across all of them, and is released by the browser if
// the page dies mid-pass. It also makes "an entry still marked syncing
// when a pass starts" unambiguous: nobody holds it.
//
const hasLocks = () => typeof navigator !== 'undefined' && Boolean(navigator.locks?.request)

function withSyncLock(fn) {
  return hasLocks() ? navigator.locks.request('bizlog-sync', fn) : fn()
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
  const pass = () => withSyncLock(() => runSync(businesses, options))
  const run = syncChain.then(pass, pass)
  syncChain = run.catch(() => {})
  return run
}
