import { createSignal } from 'solid-js'
import { state, applySyncedBusinesses, setListChangedHandler, online } from './store.js'
import { isListDirty, loadRemoved, setListDirty } from './config.js'
import { syncConfigWithDrive } from './config-sync.js'
import { isSignedIn } from './google-auth.js'
import { listEntries } from './outbox.js'
import { clearLedgerCache } from './ledger-cache.js'
import { logActivity } from './activity.js'

//
// Keeps this device's list of businesses in step with the shared copy in
// Drive (see config-sync.js for how they're merged). This is the part that
// knows about the app: when to sync, what to protect, and what to say.
//
// A sync is wanted when the list changes here (after a short pause, so a
// burst of changes is one sync), when the person signs in, and when they come
// back to the app. It never blocks anything: logging works without it, and a
// failure is shown in Configuration with a button to try again, not thrown at
// the person.
//
// `status`: { state: 'idle' | 'syncing' | 'ok' | 'error', at, error }.
//
const [status, setStatus] = createSignal({ state: 'idle', at: null, error: null })
export const businessSyncStatus = status

const SETTLE_MS = 1200
const MIN_GAP_MS = 60 * 1000
let timer = null
let running = null
let lastRunAt = 0

// Businesses that must stay on this device even if another removed them:
// there are entries for them still waiting to be sent.
async function businessesWithUnsentEntries() {
  const unsent = (await listEntries()).filter((i) => i.status !== 'synced')
  return new Set(unsent.map((i) => i.businessId))
}

export function syncBusinessList() {
  if (running) return running
  if (!online() || !isSignedIn()) {
    return Promise.resolve(false)
  }
  running = (async () => {
    setStatus({ ...status(), state: 'syncing', error: null })
    try {
      const { merge, wrote } = await syncConfigWithDrive(
        { businesses: [...state.businesses], removed: loadRemoved() },
        { protectedIds: await businessesWithUnsentEntries() },
      )
      if (merge.changedLocal) {
        applySyncedBusinesses(merge.list, merge.removed)
        for (const b of merge.dropped) {
          // Derived data for a business that's gone; the entries and receipt
          // copies stay (they may be all that's left of something).
          clearLedgerCache(b.id)
        }
        if (merge.added.length > 0) {
          logActivity(
            'info',
            `Found ${merge.added.length} ${merge.added.length === 1 ? 'business' : 'businesses'} in your Drive: ${merge.added.map((b) => b.name).join(', ')}`,
          )
        }
        if (merge.dropped.length > 0) {
          logActivity(
            'info',
            `Removed on another device: ${merge.dropped.map((b) => b.name).join(', ')}`,
          )
        }
      }
      setListDirty(false)
      lastRunAt = Date.now()
      setStatus({ state: 'ok', at: new Date().toISOString(), error: null, wrote, merge })
      return true
    } catch (err) {
      setStatus({ state: 'error', at: status().at, error: err.message })
      logActivity('warn', `Couldn't sync the business list with Drive — ${err.message}`)
      return false
    } finally {
      running = null
    }
  })()
  return running
}

// After a change here: soon, once the changes stop.
export function scheduleBusinessSync() {
  clearTimeout(timer)
  timer = setTimeout(syncBusinessList, SETTLE_MS)
}

// On sign-in and on coming back to the app: if anything is pending, or it has
// been a while.
export function syncBusinessListIfDue() {
  if (isListDirty() || Date.now() - lastRunAt > MIN_GAP_MS) return syncBusinessList()
  return Promise.resolve(false)
}

setListChangedHandler(scheduleBusinessSync)
