import { listEntries, updateQueuedEntry } from './outbox.js'
import { getPendingEdit, queueUpdate } from './pending-edits.js'
import { localFilesOf } from './entry-files.js'
import { tidyDetails } from './expense-details.js'
import { MAX_FILES_PER_ENTRY } from './attachments.js'
import { shortId } from './id.js'

//
// Adding a receipt to an expense that's already logged without one, so that it
// isn't logged a second time just to hold the photo. One not sent yet takes the
// files into its local record; one in the Sheet gets a change waiting to be
// sent (see pending-edits.js), which works signed out and offline, keeps its
// "Logged At", and is held back if the row was changed meanwhile.
//
// The entry's own details are left as they are. Only what it has blank is
// filled in from what was typed beside the receipt.
//

const FILLABLE = [
  'vendor',
  'category',
  'paymentMethod',
  'description',
  'notes',
  'mealType',
  'businessAssociates',
  'travelDestination',
  'travelStart',
  'travelEnd',
]

const blank = (v) => String(v ?? '').trim() === ''

export function withBlanksFilled(theirs, typed = {}) {
  const filled = { ...theirs }
  for (const key of FILLABLE) if (blank(filled[key]) && !blank(typed[key])) filled[key] = typed[key]
  // A reason for having no receipt is over once there is one.
  return { ...tidyDetails(filled), noReceiptReason: '' }
}

//
// `entry` is as known-entries.js has it. Returns 'unsent' or 'queued' (in the
// Sheet, to be sent), and throws, saying why, if it can't be done now.
//
export async function attachReceipt(business, entry, files, typed) {
  const item = (await listEntries()).find(
    (i) => i.businessId === business.id && shortId(i.id) === entry.id,
  )
  if (item && item.status !== 'synced') {
    if (item.status === 'syncing') {
      throw new Error('That entry is being sent right now — try again in a moment.')
    }
    if (item.evidenceUrl) {
      throw new Error('That entry’s files are part-way to Drive — add this once it has synced.')
    }
    const all = [...localFilesOf(item), ...files]
    if (all.length > MAX_FILES_PER_ENTRY) {
      throw new Error(`That entry would have more than ${MAX_FILES_PER_ENTRY} files.`)
    }
    await updateQueuedEntry(item.id, { fields: withBlanksFilled(item.fields, typed), files: all })
    return 'unsent'
  }

  const pending = await getPendingEdit(business.id, entry.id)
  if (pending?.op === 'delete') throw new Error('That entry is marked for deletion.')
  if (pending?.status === 'conflict') {
    throw new Error('That entry has a change waiting for your decision — settle it first.')
  }
  const fields = pending?.fields ?? entry.fields
  await queueUpdate({
    businessId: business.id,
    entry: { type: 'expense', id: entry.id, loggedAt: entry.loggedAt, fields },
    fields: withBlanksFilled(fields, typed),
    files,
  })
  return 'queued'
}
