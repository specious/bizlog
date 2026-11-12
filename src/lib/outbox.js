import { get, set, del, entries, createStore } from 'idb-keyval'
import { makeId, shortId } from './id.js'
import { appendRow } from './google-api.js'
import { findLedgerEntry } from './ledger.js'
import { evidenceFolderId, uploadEvidenceSet } from './evidence.js'
import { describeAttachments } from './thumbnails.js'
import { buildExpenseRow, buildMileageRow } from './entry-format.js'
import { logActivity } from './activity.js'
import { lowerFirst } from './sync-status.js'
import {
  backupsEnabled,
  deleteBackup,
  deleteBackups,
  getBackup,
  listBackups,
  saveBackup,
} from './backups.js'
import { resendCandidates, summarizeResend } from './resend.js'
import { requestPersistentStorage } from './persist-storage.js'
import { clearLedgerCache } from './ledger-cache.js'
import { dueForRetry, failureRecord } from './retry.js'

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
  // Now there's something here worth protecting from the browser's clean-up.
  requestPersistentStorage()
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
  await patchEntry(id, {
    status: 'pending',
    error: null,
    errorStage: null,
    retryAt: null,
    transient: false,
  })
  logActivity('info', 'Retry requested', { entryId: id })
}

// Puts a business's failed entries back in line, once whatever broke them
// (its Drive files, usually) has been put right.
export async function retryFailedForBusiness(businessId) {
  const failed = (await listEntries()).filter(
    (item) => item.status === 'error' && item.businessId === businessId,
  )
  await Promise.all(failed.map((item) => retryEntry(item.id)))
  return failed.length
}

//
// After a business's Drive files were rebuilt from nothing, what this device
// remembers about them points at things that no longer exist:
//   - an entry that uploaded its files before it failed holds the link and
//     the folder it uploaded to, so it would skip uploading and write a dead
//     link into the Sheet — those are forgotten so it uploads again;
//   - entries that had already synced can, if asked, be sent again into the
//     new Sheet, oldest first, keeping their IDs and "Logged At". Where the
//     device kept a backup (backups.js) the receipts go back up with them;
//     where it didn't, the row goes back without — and is marked
//     `receiptsLost`, so that it says so rather than quietly looking like an
//     entry that never had one (see entry-files.js).
// Returns what was queued: { total, restored, lost } (see resend.js).
//
export async function resetForNewStorage(businessId, { resendSynced = false } = {}) {
  const mine = (await listEntries()).filter((item) => item.businessId === businessId)
  for (const item of mine) {
    if (item.status !== 'synced' && (item.evidenceUrl || item.uploadProgress)) {
      await patchEntry(item.id, { evidenceUrl: null, uploadProgress: null })
    }
  }
  if (!resendSynced) return { total: 0, restored: 0, lost: 0 }

  const candidates = await earlierEntries(businessId, mine)
  for (const c of candidates) await queueCandidate(c)
  const summary = summarizeResend(candidates)
  if (summary.total > 0) {
    logActivity(
      'info',
      `Queued ${summary.total} earlier ${summary.total === 1 ? 'entry' : 'entries'} for the new Sheet — ${summary.restored} with receipts restored from this device, ${summary.lost} whose receipts couldn't be recovered`,
    )
  }
  return summary
}

// Writes an entry back into the outbox as pending, to be sent as if new — same
// ID, same "Logged At", its files (from a backup, if it has them) to upload.
function queueCandidate(c) {
  return set(
    keyFor(c.id),
    {
      id: c.id,
      businessId: c.businessId,
      type: c.type,
      fields: c.fields,
      createdAt: c.createdAt,
      status: 'pending',
      error: null,
      attempts: 0,
      syncedAt: null,
      evidenceUrl: null,
      uploadProgress: null,
      files: c.files,
      attachments: c.attachments,
      ...(c.receiptsLost ? { receiptsLost: true } : {}),
    },
    idbStore,
  )
}

//
// One entry that this device calls synced but whose row isn't in the Sheet
// (someone deleted it there, or the Sheet was rebuilt and the row never made
// it back): put it in line to be sent again, with its receipts from the
// backup if there is one. The status "Synced" is a claim the Sheet can
// contradict; this is how the entry gets to agree with it again.
//
export async function requeueEntry(id) {
  const item = await get(keyFor(id), idbStore)
  if (!item) throw new Error('This entry is no longer on this device')
  const backup = await getBackup(id)
  const [candidate] = resendCandidates(backup ? [backup] : [], [item])
  await queueCandidate(candidate)
  logActivity('info', `Queued to be added back to the Sheet — ${entryLabel(item)}`, {
    entryId: id,
  })
}

// The entries that could go back into a new Sheet for this business: what
// the backups and the synced history between them remember.
async function earlierEntries(businessId, mine) {
  const history = mine.filter((item) => item.status === 'synced')
  return resendCandidates(await listBackups(businessId), history)
}

// What a rebuild would bring back, without doing it — for the screen that
// asks first. { total, restored, lost }.
export async function previewResend(businessId) {
  const mine = (await listEntries()).filter((item) => item.businessId === businessId)
  return summarizeResend(await earlierEntries(businessId, mine))
}

//
// Starting a business over from nothing: what this device remembers of the
// old one is forgotten — the entries that had synced, which belong to a
// Sheet that's no longer in use, and their backups — and the unsent ones either go with them
// (`discardUnsent`) or stay, pointed at the new files, to be sent there.
//
export async function startOverLocally(businessId, { discardUnsent = false } = {}) {
  const mine = (await listEntries()).filter((item) => item.businessId === businessId)
  const doomed = mine.filter((item) => discardUnsent || item.status === 'synced')
  await Promise.all(doomed.map((item) => del(keyFor(item.id), idbStore)))
  if (!discardUnsent) await resetForNewStorage(businessId)
  // Starting over means the old business's data is gone everywhere —
  // including the receipt copies kept here, which would otherwise sit in the
  // device's storage for a Sheet that's no longer used.
  await deleteBackups(businessId)
  await clearLedgerCache(businessId)
  logActivity(
    'info',
    `Started over — forgot ${doomed.length} ${doomed.length === 1 ? 'entry' : 'entries'} from the old Sheet`,
  )
  return doomed.length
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
    retryAt: null,
    transient: false,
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
  // The person deleted the entry; a backup of it would only bring it back.
  await deleteBackup(id)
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
  await deleteBackups(businessId)
  await clearLedgerCache(businessId)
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
// A failed entry isn't tried again at once: each failure puts it off for
// longer (see retry.js), and one that can only be a person's to fix is given
// up on after a few automatic tries, so a background sync (triggered by the
// 'online' event, say) can't get stuck hammering a permanently-broken entry.
// Trouble that passes — no signal, Google throttling or down — is retried
// without limit, on that schedule. Pass { force: true } — wired to an explicit
// user tap — to retry anything now.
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

async function runSync(getBusinesses, options) {
  const { force = false, onProgress, trigger = 'manual', heldBusinessIds = new Set() } = options
  const all = await listEntries()
  // A business whose Drive files are in the trash or gone isn't a failure
  // of the entries — they wait, untouched and not counting their attempts,
  // until the files are put right.
  const held = all.filter(
    (item) => item.status !== 'synced' && heldBusinessIds.has(item.businessId),
  )
  if (held.length > 0) {
    await logActivity(
      'warn',
      `${held.length} ${held.length === 1 ? 'entry is' : 'entries are'} waiting — its business's Drive files need attention`,
    )
  }
  const due = all
    .filter((item) => {
      if (item.status === 'synced') return false
      if (heldBusinessIds.has(item.businessId)) return false
      if (item.status === 'syncing') return isAbandoned(item)
      if (item.status === 'error') return dueForRetry(item, { force })
      return true
    })
    // Oldest first, so the Sheet reads in the order things were logged —
    // matters most when a rebuilt Sheet is being refilled.
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))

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

    // Looked up now, not at the start of the pass: a Sheet or folder that
    // was rebuilt mid-pass must not be sent to by its old ID — or, worse,
    // checked for an entry's row there and judged "already sent".
    const business = getBusinesses().find((b) => b.id === item.businessId)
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
      // A copy of the entry and its files stays on the device in its own
      // store (backups.js), for rebuilding Drive if it's ever lost; the
      // outbox record below doesn't need them.
      if (backupsEnabled()) {
        const files = item.files ?? (item.photo ? [item.photo] : [])
        if (!(await saveBackup(item, files))) {
          await log(
            'warn',
            `${entryLabel(item)}: couldn't keep a copy on this device (is storage full?)`,
          )
        }
      }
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
        ...failureRecord(err, (item.attempts || 0) + 1),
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

//
// Anything else that writes to the Sheet or Drive from this device's queue
// (the changes to entries that were made offline — pending-edits.js) takes its
// turn on the same line and the same lock, so it can't run alongside a pass
// of the outbox, here or in another tab.
//
export function runExclusive(fn) {
  const pass = () => withSyncLock(fn)
  const run = syncChain.then(pass, pass)
  syncChain = run.catch(() => {})
  return run
}

export function syncOutbox(businesses, options = {}) {
  // An array, or a function returning the current one.
  const getBusinesses = typeof businesses === 'function' ? businesses : () => businesses
  const pass = () => withSyncLock(() => runSync(getBusinesses, options))
  const run = syncChain.then(pass, pass)
  syncChain = run.catch(() => {})
  return run
}
