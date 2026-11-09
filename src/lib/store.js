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

export const [pendingCount, setPendingCount] = createSignal(0)
export const [toast, setToast] = createSignal(null)

export const activeBusiness = createMemo(
  () => state.businesses.find((b) => b.id === state.activeBusinessId) || null,
)

function persistBusinesses(list) {
  setState('businesses', list)
  saveBusinesses(list)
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

let toastTimer = null
export function showToast(message, kind = 'success') {
  clearTimeout(toastTimer)
  setToast({ message, kind })
  toastTimer = setTimeout(() => setToast(null), 3200)
}
