import { deleteLedgerEntry, findLedgerEntry } from './ledger.js'
import { deleteQueuedEntry, getEntry } from './outbox.js'
import { trashEvidence } from './evidence.js'
import { shortId } from './id.js'

//
// Where an entry stands in the Sheet, asked on demand — for the buttons on
// the home list, which can't afford to look up every synced row up front.
// Resolves to one of:
//   { phase: 'found', entry }       its row, as the Ledger reads it.
//   { phase: 'missing' }            the Sheet has no row with its ID.
//   { phase: 'unavailable', reason } there's no way to ask right now.
//   { phase: 'failed', reason }     asking went wrong.
// An entry that never synced has no row to find: { phase: 'unsent' }.
//
export async function locateSheetEntry(business, item, { online, signedIn }) {
  if (item.status !== 'synced') return { phase: 'unsent' }
  if (!online) return { phase: 'unavailable', reason: 'You’re offline' }
  if (!signedIn) return { phase: 'unavailable', reason: 'Sign in to check your Sheet' }
  try {
    const entry = await findLedgerEntry(business, item.type, shortId(item.id))
    return entry ? { phase: 'found', entry } : { phase: 'missing' }
  } catch (err) {
    return { phase: 'failed', reason: err.message }
  }
}

// The words delete-copy.js speaks for where an entry is.
export const deleteSituation = (located) =>
  located.phase === 'unsent' ? 'unsent' : located.phase === 'found' ? 'in-sheet' : 'gone'

//
// Deletes an entry the way its situation (see delete-copy.js) says, and
// throws, saying which part did not happen, if it can't. The row and the
// local record go in that order, and files are dealt with before the local
// record, so a failure always leaves the entry where it can be retried — a
// row already gone from the Sheet is not "couldn't delete".
//
// `sheetEntry` is the found row, for 'in-sheet'; `evidenceUrl` is the link
// to the entry's files, if it has any.
//
export async function deleteEntry(
  business,
  item,
  { situation, sheetEntry, evidenceUrl, trashFiles },
) {
  const inSheet = situation === 'in-sheet'
  // What was said when the person asked has to still be true: a sync can
  // finish, or start, while the question is open, and discarding an entry
  // that has just reached the Sheet would leave its row behind.
  const current = await getEntry(item.id)
  if (!current) throw new Error('This entry is no longer on this device.')
  if (current.status === 'syncing') {
    throw new Error('It’s syncing right now — close this and try again in a moment.')
  }
  if ((situation === 'unsent') === (current.status === 'synced')) {
    throw new Error('This entry changed while you were deciding — close this and try again.')
  }
  if (inSheet) {
    if (!sheetEntry) {
      throw new Error('Your Sheet is being checked again — close this and try in a moment.')
    }
    try {
      await deleteLedgerEntry(business, sheetEntry, { trashFiles })
    } catch (err) {
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
  } else if (trashFiles) {
    // A row that was found has already had its files dealt with, above.
    try {
      await trashEvidence(business, { type: item.type, evidenceUrl })
    } catch (err) {
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
  }
  try {
    await deleteQueuedEntry(item.id)
  } catch (err) {
    throw new Error(
      inSheet
        ? `The row is gone from your Sheet, but this device couldn't clear its own record (${err.message}). Try again.`
        : `Couldn't remove it from this device (${err.message}).`,
      { cause: err },
    )
  }
}
