import { get, set, del, keys, createStore } from 'idb-keyval'

//
// The last Ledger read for each business, kept on this device so the Ledger
// can still be opened without a connection — to look something up, to check
// before logging a possible duplicate, to edit an entry for when it can sync
// (see pending-edits.js) — and so a duplicate check can see entries logged on
// other devices. It's a convenience copy of what's in the Sheet, never the
// record of anything: it's replaced on every read and dropped with its business.
//
// Never throws. A full disk or a browser that won't give out IndexedDB only
// means the Ledger needs a connection, as it did before.
//
const store = createStore('bizlog-ledger', 'ledgers')

export async function saveLedgerCache(businessId, entries) {
  try {
    await set(businessId, { businessId, fetchedAt: new Date().toISOString(), entries }, store)
  } catch {
    // See above.
  }
}

// { fetchedAt, entries } or null.
export async function loadLedgerCache(businessId) {
  try {
    return (await get(businessId, store)) ?? null
  } catch {
    return null
  }
}

// Year records (vehicles, tax payments, ...) kept the same way, each under its own
// key, so a Ledger read replacing its copy never drops them.
const recordsKey = (businessId, name) => `${businessId}:${name}`

export async function saveRecordsCache(businessId, name, records) {
  try {
    await set(
      recordsKey(businessId, name),
      { businessId, fetchedAt: new Date().toISOString(), records },
      store,
    )
  } catch {
    // See above.
  }
}

// The records, or null if none were kept.
export async function loadRecordsCache(businessId, name) {
  try {
    return (await get(recordsKey(businessId, name), store))?.records ?? null
  } catch {
    return null
  }
}

export const saveVehicleCache = (businessId, records) =>
  saveRecordsCache(businessId, 'vehicles', records)
export const loadVehicleCache = (businessId) => loadRecordsCache(businessId, 'vehicles')

// One business's copy, or all of them.
export async function clearLedgerCache(businessId = null) {
  try {
    if (businessId) {
      // The Ledger's copy, and every record cache that belongs to the business.
      const mine = (await keys(store)).filter(
        (k) => k === businessId || String(k).startsWith(`${businessId}:`),
      )
      await Promise.all(mine.map((k) => del(k, store)))
    } else await Promise.all((await keys(store)).map((k) => del(k, store)))
  } catch {
    // See above.
  }
}
