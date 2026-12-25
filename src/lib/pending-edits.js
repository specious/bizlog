import { tabOf, titleOf } from './entry-types.js'
import { get, set, del, entries, createStore } from 'idb-keyval'
import { shortId } from './id.js'
import {
  RowChangedError,
  RowGoneError,
  deleteLedgerEntry,
  findLedgerEntry,
  sameFields,
  updateLedgerEntry,
} from './ledger.js'
import { deleteQueuedEntry, listEntries, patchEntry, runExclusive } from './outbox.js'
import { updateBackup } from './backups.js'
import { logActivity } from './activity.js'
import { lowerFirst } from './sync-status.js'
import { dueForRetry, failureRecord } from './retry.js'

//
// Changes to entries that are already in the Sheet, made when the Sheet can't
// be reached — an edit, or a delete — kept here until it can. (An entry that
// hasn't been sent yet needs none of this: it's edited in the outbox, which
// is what it already is.)
//
// Each is a record keyed by the entry:
//   { key, businessId, entryId, type, op: 'update' | 'delete', baseline,
//     fields, files, trashFiles, label, createdAt, status, error, attempts }
// `baseline` is the entry as it was when the person first changed it — what the
// Sheet's row should still look like when this is applied. If it doesn't (the
// accountant fixed something in the Sheet meanwhile), the change is NOT
// applied: it becomes a 'conflict' for the person to decide on, because
// applying it would silently undo what someone else did, and the person
// couldn't have known. Several changes to one entry before it syncs fold into
// one: the first baseline is kept, the latest fields win, files accumulate; a
// delete replaces them all.
//
// status: 'pending' | 'syncing' | 'error' (will try again) | 'conflict' (needs
// the person). Both the Ledger and the home screen show these on top of what
// they list, so what's on screen is always what the person last made it.
//
const store = createStore('bizlog-edits', 'edits')

const keyOf = (businessId, entryId) => `${businessId}:${entryId}`
const labelOf = (type, fields) => titleOf({ type, fields })

export async function listPendingEdits(businessId = null) {
  const all = (await entries(store)).map(([, value]) => value)
  return (businessId ? all.filter((r) => r.businessId === businessId) : all).sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : 1,
  )
}

export function getPendingEdit(businessId, entryId) {
  return get(keyOf(businessId, entryId), store)
}

// What stands in the way of changing an entry offline, or null.
export function cannotQueue(entry) {
  if (!entry.id) {
    return 'This entry was logged before entries had IDs, so it can only be changed while you’re online.'
  }
  return null
}

//
// Drops every change waiting for one business: it was removed, or started over,
// and there's no longer a row for them to be written to.
export async function deletePendingEdits(businessId) {
  const doomed = await listPendingEdits(businessId)
  for (const record of doomed) await del(record.key, store)
  return doomed.length
}

//
// Records an edit. `entry` is the entry as the person saw it ({ type, id,
// loggedAt, fields }); `fields` is what they changed it to; `files` are new
// ones to add. Returns the record.
//
export async function queueUpdate({ businessId, entry, fields, files = [] }) {
  const reason = cannotQueue(entry)
  if (reason) throw new Error(reason)
  const key = keyOf(businessId, entry.id)
  const existing = await get(key, store)
  if (existing?.status === 'syncing')
    throw new Error('It’s syncing right now — try again in a moment')
  if (existing?.op === 'delete')
    throw new Error('This entry is marked for deletion — undo that first')

  const baseline = existing?.baseline ?? { fields: entry.fields, loggedAt: entry.loggedAt }
  const allFiles = [...(existing?.files ?? []), ...files]
  // Put back as it was, with nothing added: there's nothing left to do.
  if (sameFields(entry.type, fields, baseline.fields) && allFiles.length === 0) {
    await del(key, store)
    logActivity('info', `Undid the pending change — ${labelOf(entry.type, fields)}`)
    return null
  }
  const record = {
    key,
    businessId,
    entryId: entry.id,
    type: entry.type,
    op: 'update',
    baseline,
    fields,
    files: allFiles,
    label: labelOf(entry.type, fields),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    status: 'pending',
    error: null,
    attempts: 0,
  }
  await set(key, record, store)
  logActivity('info', `Change saved on this device, to send when online — ${record.label}`)
  return record
}

// Records a delete (which replaces any edit waiting for the same entry).
export async function queueDelete({ businessId, entry, trashFiles = false }) {
  const reason = cannotQueue(entry)
  if (reason) throw new Error(reason)
  const key = keyOf(businessId, entry.id)
  const existing = await get(key, store)
  if (existing?.status === 'syncing')
    throw new Error('It’s syncing right now — try again in a moment')
  const baseline = existing?.baseline ?? { fields: entry.fields, loggedAt: entry.loggedAt }
  const record = {
    key,
    businessId,
    entryId: entry.id,
    type: entry.type,
    op: 'delete',
    baseline,
    fields: null,
    files: [],
    trashFiles,
    label: labelOf(entry.type, baseline.fields),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    status: 'pending',
    error: null,
    attempts: 0,
  }
  await set(key, record, store)
  logActivity('info', `Marked for deletion, to send when online — ${record.label}`)
  return record
}

// Takes a waiting change back: the entry is as it was.
export async function cancelPendingEdit(businessId, entryId) {
  const key = keyOf(businessId, entryId)
  const existing = await get(key, store)
  if (existing?.status === 'syncing')
    throw new Error('It’s syncing right now — try again in a moment')
  await del(key, store)
  if (existing) logActivity('info', `Discarded the pending change — ${existing.label}`)
}

//
// "Keep mine" for a conflict: the Sheet's row is now what the person is
// choosing to write over, so it becomes the baseline and the change tries
// again. Only done on their say-so.
//
export async function keepMineOverSheet(businessId, entryId) {
  const key = keyOf(businessId, entryId)
  const record = await get(key, store)
  if (!record || record.status !== 'conflict') return null
  if (record.conflict?.gone) {
    throw new Error('The entry was deleted from the Sheet, so there is no row to change')
  }
  const next = {
    ...record,
    baseline: { ...record.baseline, fields: record.conflict.current },
    status: 'pending',
    error: null,
    conflict: null,
    attempts: 0,
  }
  await set(key, next, store)
  logActivity('info', `Keeping the change over the Sheet’s version — ${record.label}`)
  return next
}

// Puts failed changes back in line (the "Retry" buttons).
export async function retryPendingEdits(businessId = null) {
  const failed = (await listPendingEdits(businessId)).filter((r) => r.status === 'error')
  await Promise.all(
    failed.map((r) =>
      set(r.key, { ...r, status: 'pending', error: null, attempts: 0, retryAt: null }, store),
    ),
  )
  return failed.length
}

const patch = async (key, changes) => {
  const current = await get(key, store)
  if (!current) return null
  const next = { ...current, ...changes }
  await set(key, next, store)
  return next
}

// The entry's record on this device, if it has one (the home screen's list).
async function localItem(record) {
  return (await listEntries()).find(
    (i) => i.businessId === record.businessId && shortId(i.id) === record.entryId,
  )
}

// What changed for the record on this device once the Sheet agrees.
async function settleLocal(record, saved) {
  const item = await localItem(record)
  if (!item) return
  if (record.op === 'delete') return void (await deleteQueuedEntry(item.id))
  await patchEntry(item.id, {
    fields: record.fields,
    evidenceUrl: saved?.evidenceUrl ?? item.evidenceUrl,
    ...(record.files.length > 0 ? { attachments: null } : {}),
  })
  await updateBackup(item.id, { fields: record.fields, addFiles: record.files }).catch(() => {})
}

async function applyOne(record, business) {
  const entry = {
    type: record.type,
    tab: tabOf(record.type),
    id: record.entryId,
    rowNumber: null, // found again by its ID
    loggedAt: record.baseline.loggedAt,
    fields: record.baseline.fields,
  }
  try {
    if (record.op === 'delete') {
      await deleteLedgerEntry(business, entry, { trashFiles: record.trashFiles })
      return { done: true }
    }
    const saved = await updateLedgerEntry(business, entry, record.fields, record.files)
    return { done: true, saved }
  } catch (err) {
    if (err instanceof RowGoneError) {
      // Already gone is what a delete wanted; an edit has nothing to write to.
      return record.op === 'delete' ? { done: true } : { conflict: { gone: true } }
    }
    if (err instanceof RowChangedError) {
      const current = await findLedgerEntry(business, record.type, record.entryId)
      // An earlier attempt got as far as writing the row and was cut off before
      // it could say so: the Sheet already has this change.
      if (
        record.op === 'update' &&
        current &&
        sameFields(record.type, current.fields, record.fields)
      ) {
        return { done: true, saved: { evidenceUrl: current.evidenceUrl } }
      }
      return { conflict: { current: current?.fields ?? null, gone: !current } }
    }
    throw err
  }
}

//
// Sends what's waiting, one at a time, on the outbox's line (see runExclusive).
// A change that can't be applied because the row changed under it is set aside
// as a conflict and left alone until the person decides. Errors are retried on
// later passes up to a limit, as outbox entries are; `force` (a tap on Sync or
// Retry) ignores the limit. Returns { synced, failed, conflicts }.
//
export function syncPendingEdits(
  getBusinesses,
  { force = false, onProgress, heldBusinessIds = new Set() } = {},
) {
  return runExclusive(async () => {
    const due = (await listPendingEdits())
      // A business whose Drive files are in the trash or gone waits, like its
      // entries do, until they're put right.
      .filter((r) => !heldBusinessIds.has(r.businessId))
      .filter(
        (r) =>
          r.status === 'pending' ||
          // Left "syncing" by a page that went away mid-pass: the lock is ours now.
          r.status === 'syncing' ||
          (r.status === 'error' && dueForRetry(r, { force })),
      )
    let synced = 0
    let failed = 0
    let conflicts = 0
    for (const queued of due) {
      const record = await get(queued.key, store)
      if (!record || record.status === 'conflict') continue
      const business = getBusinesses().find((b) => b.id === record.businessId)
      if (!business) {
        await patch(record.key, {
          status: 'error',
          error: 'That business was removed from configuration',
        })
        failed++
        continue
      }
      await patch(record.key, { status: 'syncing' })
      onProgress?.()
      try {
        const outcome = await applyOne(record, business)
        if (outcome.done) {
          await settleLocal(record, outcome.saved)
          await del(record.key, store)
          logActivity(
            'info',
            `${record.op === 'delete' ? 'Deleted' : 'Updated'} in your Sheet — ${record.label}`,
          )
          synced++
        } else {
          await patch(record.key, { status: 'conflict', error: null, conflict: outcome.conflict })
          logActivity(
            'warn',
            outcome.conflict.gone
              ? `${record.label}: it was deleted from the Sheet, so the change wasn’t applied`
              : `${record.label}: the Sheet’s row was changed meanwhile, so the change wasn’t applied`,
          )
          conflicts++
        }
      } catch (err) {
        const message = String(err?.message || err)
        await patch(record.key, {
          status: 'error',
          error: message,
          ...failureRecord(err, (record.attempts || 0) + 1),
        })
        logActivity('error', `${record.label}: couldn’t send the change — ${lowerFirst(message)}`)
        failed++
      }
      onProgress?.()
    }
    return { synced, failed, conflicts }
  })
}
