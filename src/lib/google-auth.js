//
// Thin wrapper around Google Identity Services' token client. This app has
// no backend, so auth is purely client-side: the user grants this app
// permission (scoped to Sheets, and only to Drive files the app itself
// creates) and we hold an access token in memory for the session. Nothing
// is ever persisted to disk here — a fresh token is requested on each
// app launch.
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

let tokenClient = null
let accessToken = null
let tokenExpiresAt = 0
let notify = () => {}
let pendingRequest = null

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
  if (resp.error) {
    accessToken = null
    tokenExpiresAt = 0
    notify({ signedIn: false })
    return false
  }
  accessToken = resp.access_token
  tokenExpiresAt = Date.now() + (Number(resp.expires_in) - 60) * 1000
  notify({ signedIn: true })
  return true
}

//
// Loads the GIS script and creates the token client. Also makes one
// silent attempt to pick up an existing session, so a returning user
// doesn't have to tap "Sign in" every single launch.
//
export async function initAuth(clientId, onChange) {
  notify = onChange || notify
  await loadScript('https://accounts.google.com/gsi/client')
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES,
    callback: handleTokenResponse,
  })
  tokenClient.requestAccessToken({ prompt: '' })
}

//
// Interactive sign-in — must be called from a user gesture (a click
// handler). Shows Google's consent UI the first time, and is near-instant
// on later taps once the user has already granted access.
//
export function signIn() {
  if (!tokenClient) throw new Error('Auth not initialized — try again in a moment')
  tokenClient.requestAccessToken({ prompt: 'consent' })
}

export function signOut() {
  if (accessToken) window.google.accounts.oauth2.revoke(accessToken, () => {})
  accessToken = null
  tokenExpiresAt = 0
  notify({ signedIn: false })
}

export function isSignedIn() {
  return Boolean(accessToken) && Date.now() < tokenExpiresAt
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

    const timeoutId = setTimeout(() => {
      tokenClient.callback = handleTokenResponse
      reject(new Error('sign-in-timeout'))
    }, TOKEN_TIMEOUT_MS)

    tokenClient.callback = (resp) => {
      clearTimeout(timeoutId)
      tokenClient.callback = handleTokenResponse
      if (handleTokenResponse(resp)) resolve(accessToken)
      else reject(new Error('sign-in-required'))
    }
    tokenClient.requestAccessToken({ prompt: '' })
  }).finally(() => {
    pendingRequest = null
  })

  return pendingRequest
}
