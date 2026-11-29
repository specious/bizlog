//
// Thin wrapper around Google Identity Services' token client. This app has
// no backend, so auth is purely client-side: the user grants this app
// permission (scoped to Sheets, and only to Drive files the app itself
// creates) and we hold an access token. The token is also kept in
// localStorage until it expires (about an hour), so a reload or restart
// within that time stays signed in; after that, a fresh one is requested.
//
// openid/email/profile exist only so the Configuration screen can say
// which Google account is signed in — they grant no access to anything
// in the account. They're non-sensitive, so Google grants them whether or
// not they're declared on the consent screen.
//
export const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
].join(' ')

const TOKEN_TIMEOUT_MS = 15000
const SESSION_KEY = 'bizlog.hadGoogleSession'
const TOKEN_KEY = 'bizlog.googleToken'

let tokenClient = null
let accessToken = null
let tokenExpiresAt = 0
let lastError = null
let notify = () => {}
let pendingRequest = null
// Set while a silent refresh is waiting on Google, so a failure that
// arrives through error_callback can reject it straight away.
let failPending = null
let expiryTimer = null
// Set once the app has been told the held token lapsed, so it hears about
// it once rather than on every check.
let expiryReported = false
// Set when someone taps Sign in, until Google answers (with a token or without
// one), so the app can tell a window they just opened and closed from a quiet
// background refresh that failed. Only the first deserves a message.
let interactive = false

// Whether this browser has ever completed a sign-in. Browsers hold the
// token only in memory, so a returning launch has to ask Google for a
// fresh one; remembering that it *can* is what lets the app try that quietly
// (and only for people who have signed in before — a first-time visitor
// shouldn't have a Google popup attempted at them in the background).
function rememberSession(had) {
  try {
    if (had) localStorage.setItem(SESSION_KEY, '1')
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // Storage blocked — the app just won't attempt silent refreshes.
  }
}

export function hasPriorSession() {
  try {
    return localStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}

// The token and when it lapses, so a reload doesn't throw away a token that
// is still good. Cleared on sign-out and on any OAuth error.
function persistToken() {
  try {
    if (accessToken) {
      localStorage.setItem(TOKEN_KEY, JSON.stringify({ accessToken, tokenExpiresAt }))
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // Storage blocked — the token just won't survive a reload.
  }
}

// Picks up a saved token if it hasn't expired. An expired one is dropped.
function restoreToken() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null')
    if (saved?.accessToken && Date.now() < saved.tokenExpiresAt) {
      accessToken = saved.accessToken
      tokenExpiresAt = saved.tokenExpiresAt
      return
    }
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Unreadable or blocked — start signed out.
  }
}

//
// The token lapses on its own, with nothing from Google to say so, and the
// app only learns of a change of sign-in state through `notify`. So report
// the lapse ourselves, at the moment it happens. Timers don't run while a
// device sleeps or a tab is frozen, so checkExpiry() is also called when the
// app comes back to the foreground.
//
function scheduleExpiry() {
  clearTimeout(expiryTimer)
  expiryReported = false
  if (!accessToken) return
  // setTimeout stores its delay in 32 bits; a token never lasts this long
  // anyway, but a bad expires_in shouldn't fire it immediately.
  const delay = Math.min(Math.max(tokenExpiresAt - Date.now(), 0), 2 ** 31 - 1)
  expiryTimer = setTimeout(checkExpiry, delay)
}

export function checkExpiry() {
  if (!accessToken || expiryReported || Date.now() < tokenExpiresAt) return
  expiryReported = true
  notify({ signedIn: false, expired: true })
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve()
    const el = document.createElement('script')
    el.src = src
    el.async = true
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`Failed to load ${src}`))
    document.head.appendChild(el)
  })
}

function handleTokenResponse(resp) {
  const asked = interactive
  interactive = false
  if (resp.error) {
    accessToken = null
    tokenExpiresAt = 0
    lastError = resp.error
    persistToken()
    scheduleExpiry()
    notify({ signedIn: false, error: resp.error, interactive: asked })
    return false
  }
  accessToken = resp.access_token
  tokenExpiresAt = Date.now() + (Number(resp.expires_in) - 60) * 1000
  lastError = null
  rememberSession(true)
  persistToken()
  scheduleExpiry()
  notify({ signedIn: true, interactive: asked })
  return true
}

//
// Google reports a sign-in that never produced a response — the popup was
// blocked (a refresh attempted without a tap), or closed — through
// error_callback, not callback. Without handling it, a refresh that can't
// happen looked like a 15-second hang. Unlike an OAuth error, this says
// nothing about the token we already hold, so it's left alone.
//
function handleTokenError(err) {
  const asked = interactive
  interactive = false
  lastError = err?.type || 'unknown'
  failPending?.()
  notify({ signedIn: isSignedIn(), error: lastError, interactive: asked })
}

//
// Loads the GIS script and creates the token client. A saved token that is
// still good is used as-is — no popup, and it works offline. Otherwise, for
// someone who has signed in before, makes one silent attempt to get a new
// one, so they don't have to tap "Sign in" every launch.
//
export async function initAuth(clientId, onChange) {
  notify = onChange || notify
  restoreToken()
  scheduleExpiry()
  // Reported before the script loads, so the app is signed in straight away.
  if (isSignedIn()) notify({ signedIn: true })
  await loadScript('https://accounts.google.com/gsi/client')
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES,
    callback: handleTokenResponse,
    error_callback: handleTokenError,
  })
  if (!isSignedIn() && hasPriorSession()) tokenClient.requestAccessToken({ prompt: '' })
}

//
// Interactive sign-in — must be called from a user gesture (a click
// handler). Shows Google's consent UI the first time, and is near-instant
// on later taps once the user has already granted access.
//
// `chooseAccount` always asks which Google account to use — for someone whose
// files are in a different one from the account that's signed in.
export function signIn({ chooseAccount = false } = {}) {
  if (!tokenClient) throw new Error('Auth not initialized — try again in a moment')
  // The consent screen is for the first sign-in; after that it's just a
  // reminder of something already granted, and re-showing it on every
  // re-sign-in is friction for exactly the person trying to get unstuck.
  const prompt = chooseAccount ? 'select_account' : hasPriorSession() ? '' : 'consent'
  interactive = true
  tokenClient.requestAccessToken({ prompt })
}

export function signOut() {
  if (accessToken) window.google?.accounts?.oauth2.revoke(accessToken, () => {})
  accessToken = null
  tokenExpiresAt = 0
  persistToken()
  scheduleExpiry()
  rememberSession(false)
  notify({ signedIn: false })
}

export function isSignedIn() {
  return Boolean(accessToken) && Date.now() < tokenExpiresAt
}

// 'ok'      — a token that's still good
// 'expired' — we held one and it has lapsed (they last about an hour)
// 'signed-out' — we hold none
export function sessionStatus() {
  if (isSignedIn()) return 'ok'
  return accessToken ? 'expired' : 'signed-out'
}

// Everything worth showing about the session, for the activity panel.
export function sessionInfo() {
  return { state: sessionStatus(), expiresAt: tokenExpiresAt || null, error: lastError }
}

//
// Returns a valid access token, silently refreshing if the cached one has
// expired. Rejects with 'sign-in-required' if the refresh needs user
// interaction — callers should catch that and prompt for a sign-in tap
// rather than retrying in a loop.
//
// Concurrent callers share a single in-flight request (GIS's token client
// only has one callback slot, so firing several requestAccessToken calls
// at once would let later calls silently orphan earlier callers' promises)
// and a timeout guarantees this never hangs forever if GIS never calls back.
//
export function getAccessToken(force = false) {
  if (!force && isSignedIn()) return Promise.resolve(accessToken)
  if (pendingRequest) return pendingRequest

  pendingRequest = new Promise((resolve, reject) => {
    if (!tokenClient) {
      reject(new Error('Auth not initialized'))
      return
    }

    const settle = () => {
      clearTimeout(timeoutId)
      tokenClient.callback = handleTokenResponse
      failPending = null
    }
    const timeoutId = setTimeout(() => {
      settle()
      reject(new Error('sign-in-timeout'))
    }, TOKEN_TIMEOUT_MS)

    failPending = () => {
      settle()
      reject(new Error('sign-in-required'))
    }
    tokenClient.callback = (resp) => {
      settle()
      if (handleTokenResponse(resp)) resolve(accessToken)
      else reject(new Error('sign-in-required'))
    }
    tokenClient.requestAccessToken({ prompt: '' })
  }).finally(() => {
    pendingRequest = null
  })

  return pendingRequest
}
