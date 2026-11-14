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

// The vehicle records (see vehicle-store.js) kept the same way, under their
// own key, so a Ledger read replacing its copy never drops them.
const vehiclesKey = (businessId) => `${businessId}:vehicles`

export async function saveVehicleCache(businessId, records) {
  try {
    await set(
      vehiclesKey(businessId),
      { businessId, fetchedAt: new Date().toISOString(), records },
      store,
    )
  } catch {
    // See above.
  }
}

// The records, or null if none were kept.
export async function loadVehicleCache(businessId) {
  try {
    return (await get(vehiclesKey(businessId), store))?.records ?? null
  } catch {
    return null
  }
}

// One business's copy, or all of them.
export async function clearLedgerCache(businessId = null) {
  try {
    if (businessId) await Promise.all([del(businessId, store), del(vehiclesKey(businessId), store)])
    else await Promise.all((await keys(store)).map((k) => del(k, store)))
  } catch {
    // See above.
  }
}
