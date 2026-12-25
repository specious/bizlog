import { deleteEntriesForBusiness, listEntries } from './outbox.js'
import { deletePendingEdits, listPendingEdits } from './pending-edits.js'
import { cardBusinessIds, forgetCatchUp, forgetLoggedLines, listCards } from './catch-up-store.js'
import { clearDrafts, countDrafts } from './drafts.js'

//
// What this device keeps for a business besides its place in the list, gathered
// in one place: so that removing a business, or starting it over, leaves nothing
// behind that no screen can reach, and so that one isn't dropped while work for
// it is waiting here.
//

const filesIn = (records) => records.reduce((n, r) => n + (r.files?.length ?? 0), 0)

// What would be lost with the business, counted, for saying so beforehand.
export async function unfinishedWork(businessId) {
  const entries = (await listEntries()).filter((i) => i.businessId === businessId)
  const changes = await listPendingEdits(businessId)
  const cards = await listCards(businessId)
  return {
    unsent: entries.filter((i) => i.status !== 'synced').length,
    changes: changes.length,
    changeFiles: filesIn(changes),
    cards: cards.length,
    cardFiles: filesIn(cards),
    drafts: await countDrafts(businessId),
  }
}

// Forgets all of it. Each part is tried even if another fails; the first
// failure is thrown once they have.
export async function forgetBusiness(businessId) {
  const results = await Promise.allSettled(
    [deleteEntriesForBusiness, deletePendingEdits, forgetCatchUp, clearDrafts].map((forget) =>
      forget(businessId),
    ),
  )
  const failed = results.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
}

//
// What goes with the old Sheet when a business starts over, besides the entries
// (see startOverLocally): the changes waiting to be sent to its rows, and which
// statement lines were logged there. Cards still on the Catch up list stay:
// they haven't been logged anywhere yet.
//
export async function forgetOldSheet(businessId) {
  await deletePendingEdits(businessId)
  await forgetLoggedLines(businessId)
}

//
// Businesses that must stay on this device even if another removed them: there
// is work for them here that hasn't reached the Sheet. A draft doesn't count,
// being a form nobody saved.
//
export async function businessesWithWork() {
  const unsent = (await listEntries()).filter((i) => i.status !== 'synced')
  const changes = await listPendingEdits()
  return new Set([
    ...[...unsent, ...changes].map((r) => r.businessId),
    ...(await cardBusinessIds()),
  ])
}
