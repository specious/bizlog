import { tabOf } from './entry-types.js'
import { shortId } from './id.js'
import { formatMoney, formatNumber, formatRatePerMile } from './format.js'

//
// What's on screen is what the person last made it: an entry with a change
// waiting to be sent (see pending-edits.js) is shown as it will be once sent,
// with the waiting change attached as `pending` so the row can say so.
// Pure, so it's tested.
//
// `records` are the waiting changes; entries are matched to them by Entry ID.
// An entry from the Ledger carries its ID as `id`; one from the outbox has the
// full ID, of which the Entry ID is the short form — pass `idOf` to say which.
//
export function overlayPending(entries, records, idOf = (e) => e.id) {
  if (records.length === 0) return entries
  const byId = new Map(records.map((r) => [`${r.type}:${r.entryId}`, r]))
  return entries.map((entry) => {
    const id = idOf(entry)
    const record = id && byId.get(`${entry.type}:${id}`)
    if (!record) return entry
    if (record.op === 'delete') return { ...entry, pending: record }
    return {
      ...entry,
      fields: record.fields,
      // A file waiting to be added is a receipt this entry is about to have —
      // and, added to files it already has, makes several (see addEvidence).
      ...(record.files.length > 0
        ? { hasEvidence: true, attachmentKind: attachmentKindAfter(entry, record.files.length) }
        : {}),
      pending: record,
    }
  })
}

// 'file' (one) or 'folder' (several) once `added` files have been added to the
// entry, or undefined where that can't be said: it has a file whose kind
// wasn't read, so it isn't known to be a real one.
function attachmentKindAfter(entry, added) {
  if (!entry.hasEvidence) return added === 1 ? 'file' : 'folder'
  return entry.attachmentKind ? 'folder' : undefined
}

// For entries from the outbox, whose `id` is the long one.
export const overlayPendingOnOutbox = (items, records) =>
  overlayPending(items, records, (item) => shortId(item.id))

// How a waiting change is described in a few words, for a badge.
export function pendingLabel(record) {
  if (record.status === 'conflict') {
    return record.conflict?.gone ? 'Deleted in Sheet' : 'Needs your decision'
  }
  if (record.status === 'error') return 'Couldn’t send'
  return record.op === 'delete' ? 'Delete waiting' : 'Edit waiting'
}

const FIELD_LABELS = {
  expense: [
    ['date', 'Date'],
    ['vendor', 'Vendor'],
    ['amount', 'Amount', formatMoney],
    ['category', 'Category'],
    ['paymentMethod', 'Paid with'],
    ['description', 'Purpose'],
    ['noReceiptReason', 'No receipt'],
    ['mealType', 'Kind of meal'],
    ['businessAssociates', 'With'],
    ['travelDestination', 'Trip to'],
    ['travelStart', 'Left'],
    ['travelEnd', 'Returned'],
    ['notes', 'Notes'],
  ],
  mileage: [
    ['date', 'Date'],
    ['from', 'From'],
    ['to', 'To'],
    ['purpose', 'Purpose'],
    ['miles', 'Miles', (v) => formatNumber(v, 3)],
    ['rate', 'Rate', formatRatePerMile],
    ['vehicle', 'Vehicle'],
    ['odometerStart', 'Odometer start'],
    ['odometerEnd', 'Odometer end'],
    ['notes', 'Notes'],
  ],
}

// What differs between two versions of an entry, as [{ label, from, to }] — for
// showing someone exactly what a waiting change would do (or what changed in
// the Sheet meanwhile). Empty values are shown as "(none)".
export function fieldChanges(type, before, after) {
  const changes = []
  for (const [key, label, format = String] of FIELD_LABELS[type]) {
    const a = before?.[key] ?? ''
    const b = after?.[key] ?? ''
    const numeric = key === 'amount' || key === 'miles' || key === 'rate'
    const same = numeric ? Number(a) === Number(b) : String(a).trim() === String(b).trim()
    if (same) continue
    // A figure that was never filled in reads back from the Sheet as 0.
    const show = (v) =>
      String(v).trim() === '' || (numeric && Number(v) === 0) ? '(none)' : format(v)
    changes.push({ label, from: show(a), to: show(b) })
  }
  return changes
}

//
// An entry in the Sheet, as far as this device's own record of it can say —
// for editing or deleting it while the Sheet can't be asked. It has no row
// position (it's found by its ID when the change is sent), and `offline` tells
// the forms to keep the change for later instead of writing it. `item` is an
// outbox record, possibly with a waiting change laid over it.
//
export function offlineEntryOf(item) {
  return {
    type: item.type,
    tab: tabOf(item.type),
    rowNumber: null,
    id: shortId(item.id),
    loggedAt: item.createdAt,
    fields: item.fields,
    evidenceUrl: item.evidenceUrl || null,
    hasEvidence: Boolean(item.evidenceUrl) || (item.attachments?.length ?? 0) > 0,
    offline: true,
  }
}
