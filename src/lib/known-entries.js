import { shortId } from './id.js'
import { listEntries } from './outbox.js'
import { listBackups } from './backups.js'
import { loadLedgerCache } from './ledger-cache.js'
import { listPendingEdits } from './pending-edits.js'
import { localFilesOf } from './entry-files.js'
import { hasReceipt } from './receipts.js'
import { findDuplicateFiles, findDuplicates } from './duplicates.js'

//
// Everything this device knows about a business's entries, from the three
// places it knows them — for checking a new one against (see duplicates.js).
// Saving an entry never touches the network (it has to work in a car park with
// no signal), so the check can't ask the Sheet; it asks what's here:
//   - the outbox: entries waiting to send and recently sent ones, which are
//     the likeliest things to be entered twice;
//   - the last Ledger read (ledger-cache.js): everything in the Sheet as of
//     then, including entries logged from other devices;
//   - the receipt backups: every entry this device has sent, with its files.
// One record per entry (by Entry ID); where more than one place has it, the
// outbox's is the freshest, then the Ledger's, then the backup's, and the files
// from any of them are kept. A change waiting to be sent is laid over the top;
// `deleting` and `conflict` mark an entry that shouldn't be added to.
//
export async function knownEntries(business) {
  const known = new Map()
  const add = (id, entry) => {
    const have = known.get(id)
    if (!have) return known.set(id, entry)
    have.files = [...have.files, ...entry.files]
    have.hasReceipt ||= entry.hasReceipt
  }

  for (const item of await listEntries()) {
    if (item.businessId !== business.id) continue
    add(shortId(item.id), {
      id: shortId(item.id),
      type: item.type,
      fields: item.fields,
      loggedAt: item.createdAt,
      hasReceipt: hasReceipt(item),
      files: localFilesOf(item),
    })
  }
  const cached = await loadLedgerCache(business.id)
  for (const e of cached?.entries ?? []) {
    if (!e.id) continue
    add(e.id, {
      id: e.id,
      type: e.type,
      fields: e.fields,
      loggedAt: e.loggedAt,
      hasReceipt: hasReceipt(e),
      files: [],
    })
  }
  for (const b of await listBackups(business.id)) {
    add(shortId(b.id), {
      id: shortId(b.id),
      type: b.type,
      fields: b.fields,
      loggedAt: b.createdAt,
      hasReceipt: b.hadFiles,
      files: b.files ?? [],
    })
  }
  for (const change of await waitingChanges(business.id)) {
    const entry = known.get(change.entryId)
    if (!entry) continue
    if (change.op === 'delete') {
      entry.deleting = true
      continue
    }
    entry.fields = change.fields
    entry.conflict = change.status === 'conflict'
    if (change.files?.length) {
      entry.hasReceipt = true
      entry.files = [...entry.files, ...change.files]
    }
  }
  return [...known.values()]
}

// Without them the check is only less exact, so it still runs.
async function waitingChanges(businessId) {
  try {
    return await listPendingEdits(businessId)
  } catch {
    return []
  }
}

//
// What `candidate` ({ type, fields }) duplicates among the entries this device
// knows, with `files` being attached to it. `excludeId` is the entry's own
// Entry ID when it's being edited. Never throws and never takes long enough to
// notice: a check that fails is no check, and must not stand between someone
// and saving their entry.
//
export async function checkForDuplicates(business, candidate, { files = [], excludeId } = {}) {
  try {
    const known = await knownEntries(business)
    const fileMatches = files.length > 0 ? await findDuplicateFiles(files, known) : new Set()
    return findDuplicates(candidate, known, { fileMatches, excludeId })
  } catch (err) {
    console.warn('Duplicate check failed', err)
    return []
  }
}
