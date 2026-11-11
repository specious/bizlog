import { createStore } from 'solid-js/store'
import { createSignal, createMemo } from 'solid-js'
import {
  loadBusinesses,
  saveBusinesses,
  loadActiveBusinessId,
  saveActiveBusinessId,
} from './config.js'

export const [state, setState] = createStore({
  businesses: loadBusinesses(),
  activeBusinessId: loadActiveBusinessId(),
  signedIn: false,
  authReady: false,
  // { name, email, picture } of the signed-in Google account, or null while it's
  // loading, if the lookup failed, or when signed out.
  profile: null,
})

// What's on this device waiting to go out: { pending, syncing, failed,
// lastSyncedAt }, over every business. Feeds the status strip on the home
// screen and the activity panel.
export const [queue, setQueue] = createSignal({
  pending: 0,
  syncing: 0,
  failed: 0,
  lastSyncedAt: null,
})
// { state: 'ok' | 'expired' | 'signed-out', expiresAt, error } — mirrors
// google-auth.js, which isn't reactive (see App's syncSession).
export const [session, setSession] = createSignal({
  state: 'signed-out',
  expiresAt: null,
  error: null,
})
export const [online, setOnline] = createSignal(
  typeof navigator === 'undefined' || navigator.onLine,
)
export const [syncRunning, setSyncRunning] = createSignal(false)
// { at, trigger, result } of the most recent sync attempt this session,
// including the ones that stopped before sending anything (and why).
export const [lastAttempt, setLastAttempt] = createSignal(null)
export const [toast, setToast] = createSignal(null)
// What the last look at each business's Drive files found, by business id:
// { checkedAt, checks, tabs, diagnosis } — see storage-health.js. A business
// with no entry hasn't been looked at yet this session.
export const [storageHealth, setStorageHealth] = createSignal({})
// The id of the business whose repair sheet is open, or null.
export const [repairBusinessId, setRepairBusinessId] = createSignal(null)

export const activeBusiness = createMemo(
  () => state.businesses.find((b) => b.id === state.activeBusinessId) || null,
)

// Stored first, shown second: a change that couldn't be saved throws here
// and never appears, rather than showing up now and vanishing on reload.
function persistBusinesses(list) {
  saveBusinesses(list)
  setState('businesses', list)
}

export function addBusiness(business) {
  persistBusinesses([...state.businesses, business])
  setActiveBusinessId(business.id)
}

//
// Wholesale replace (used by config import). Unlike addBusiness, the
// current activeBusinessId might not exist in the new list at all — a
// stale reference here would silently resolve to no business selected,
// so we fall back to the first imported one instead of leaving the user
// looking at an "add a business" empty state despite having businesses.
//
export function replaceBusinesses(list) {
  persistBusinesses(list)
  const stillValid = list.some((b) => b.id === state.activeBusinessId)
  if (!stillValid) setActiveBusinessId(list[0]?.id || null)
}

// Merges fields into one business — new Drive IDs after a repair, say.
export function updateBusiness(id, patch) {
  persistBusinesses(state.businesses.map((b) => (b.id === id ? { ...b, ...patch } : b)))
}

export function removeBusiness(id) {
  const next = state.businesses.filter((b) => b.id !== id)
  persistBusinesses(next)
  if (state.activeBusinessId === id) setActiveBusinessId(next[0]?.id || null)
}

export function setActiveBusinessId(id) {
  setState('activeBusinessId', id)
  saveActiveBusinessId(id)
}

export function setSignedIn(value) {
  setState('signedIn', value)
}

export function setProfile(value) {
  setState('profile', value)
}

export function setAuthReady(value) {
  setState('authReady', value)
}

// An error stays up longer than a confirmation: it's the one that has to be
// read, and it often says what to do next.
let toastTimer = null
export function showToast(message, kind = 'success') {
  clearTimeout(toastTimer)
  setToast({ message, kind })
  toastTimer = setTimeout(() => setToast(null), kind === 'error' ? 7000 : 3200)
}
