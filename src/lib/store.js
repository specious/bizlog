import { createStore } from 'solid-js/store'
import { createSignal, createMemo } from 'solid-js'
import {
  loadBusinesses,
  saveBusinesses,
  loadActiveBusinessId,
  saveActiveBusinessId,
  loadRemoved,
  saveRemoved,
  setListDirty,
  mergeImported,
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
// What's wrong with the Google client ID this build was made with, as
// { title, detail, fix } (see client-id.js), or null when it's usable. A build
// with a problem can't sign anyone in, so the screens that would offer a Sign
// in button say so instead.
export const [signInProblem, setSignInProblem] = createSignal(null)
// How the last sign-in someone asked for ended without a token: Google's name
// for it (popup_closed, access_denied…), or null. Cleared by a sign-in that
// works. See sign-in-trouble.js.
export const [signInTrouble, setSignInTrouble] = createSignal(null)
// { at, trigger, result } of the most recent sync attempt this session,
// including the ones that stopped before sending anything (and why).
export const [lastAttempt, setLastAttempt] = createSignal(null)
export const [toast, setToast] = createSignal(null)
// How far this device's clock is behind Google's, in ms, from the latest response
// (negative when ahead), or null before any — see clock.js.
export const [clockSkew, setClockSkew] = createSignal(null)
// What the last look at each business's Drive files found, by business id:
// { checkedAt, checks, tabs, diagnosis } — see storage-health.js. A business
// with no entry hasn't been looked at yet this session.
export const [storageHealth, setStorageHealth] = createSignal({})
// The id of the business whose repair sheet is open, or null.
export const [repairBusinessId, setRepairBusinessId] = createSignal(null)

export const activeBusiness = createMemo(
  () => state.businesses.find((b) => b.id === state.activeBusinessId) || null,
)

// Told whenever the list changes in a way the shared copy in Drive should hear
// about (see business-sync.js, which registers here).
let onListChanged = () => {}
export function setListChangedHandler(fn) {
  onListChanged = fn
}

// Stored first, shown second: a change that couldn't be saved throws here
// and never appears, rather than showing up now and vanishing on reload.
function persistBusinesses(list, { shared = true } = {}) {
  saveBusinesses(list)
  setState('businesses', list)
  if (shared) {
    setListDirty(true)
    onListChanged()
  }
}

const touched = (business) => ({ ...business, updatedAt: new Date().toISOString() })

export function addBusiness(business) {
  persistBusinesses([...state.businesses, touched(business)])
  setActiveBusinessId(business.id)
}

//
// Adds the businesses of an imported config file (see mergeImported); it never
// removes one. The current business stays selected unless there wasn't one.
//
export function importBusinesses(incoming) {
  persistBusinesses(mergeImported(state.businesses, incoming.map(touched)))
  if (!state.businesses.some((b) => b.id === state.activeBusinessId)) {
    setActiveBusinessId(state.businesses[0]?.id || null)
  }
}

//
// What a sync with Drive found (see business-sync.js): the list as it should
// now be, and the removals to remember. Not reported back to Drive — it came
// from there. The selected business falls back to the first if it was removed
// elsewhere.
//
export function applySyncedBusinesses(list, removed) {
  saveRemoved(removed)
  persistBusinesses(list, { shared: false })
  if (!list.some((b) => b.id === state.activeBusinessId)) {
    setActiveBusinessId(list[0]?.id || null)
  }
}

// Merges fields into one business — new Drive IDs after a repair, say.
export function updateBusiness(id, patch) {
  persistBusinesses(state.businesses.map((b) => (b.id === id ? touched({ ...b, ...patch }) : b)))
}

export function removeBusiness(id) {
  const next = state.businesses.filter((b) => b.id !== id)
  const removed = [
    ...loadRemoved().filter((r) => r.id !== id),
    { id, removedAt: new Date().toISOString() },
  ]
  // The list first: if it can't be saved nothing was removed, so nothing is
  // remembered as removed. (The sync this triggers waits a moment, by which
  // time the removal below has been recorded.)
  persistBusinesses(next)
  saveRemoved(removed)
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
