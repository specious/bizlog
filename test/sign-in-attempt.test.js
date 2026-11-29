import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'

//
// google-auth.js tells the app whether a sign-in outcome follows a tap on Sign
// in or is a background refresh, because only the first deserves a message
// ("the window closed, here are the usual causes"). Google's script is
// replaced here with a stand-in that lets the test play Google's part.
//
let config // what google-auth.js passed to initTokenClient
let requested // the options of each requestAccessToken call
const events = []

before(async () => {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  globalThis.document = { querySelector: () => ({}) } // the script is "already loaded"
  requested = []
  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg) => {
            config = cfg
            return { requestAccessToken: (options) => requested.push(options) }
          },
          revoke: () => {},
        },
      },
    },
  }
  const { initAuth } = await import('../src/lib/google-auth.js')
  await initAuth('123-abc.apps.googleusercontent.com', (event) => events.push(event))
})

after(async () => {
  const { signOut } = await import('../src/lib/google-auth.js')
  signOut() // stops the token's expiry timer, which would keep the test process alive
  delete globalThis.window
  delete globalThis.document
  delete globalThis.localStorage
})

const last = () => events[events.length - 1]

test('a window closed after a tap on Sign in is reported as the person’s attempt', async () => {
  const { signIn } = await import('../src/lib/google-auth.js')
  signIn()
  assert.equal(requested.length, 1)
  config.error_callback({ type: 'popup_closed' })
  assert.deepEqual(last(), { signedIn: false, error: 'popup_closed', interactive: true })
})

test('the same failure with no tap is a background one', () => {
  config.error_callback({ type: 'popup_failed_to_open' })
  assert.deepEqual(last(), { signedIn: false, error: 'popup_failed_to_open', interactive: false })
})

test('one tap is one attempt: the next outcome is a background one again', async () => {
  const { signIn } = await import('../src/lib/google-auth.js')
  signIn()
  config.error_callback({ type: 'popup_closed' })
  assert.equal(last().interactive, true)
  config.error_callback({ type: 'popup_closed' })
  assert.equal(last().interactive, false)
})

test('an OAuth refusal after a tap is reported the same way', async () => {
  const { signIn } = await import('../src/lib/google-auth.js')
  signIn()
  config.callback({ error: 'access_denied' })
  assert.deepEqual(last(), { signedIn: false, error: 'access_denied', interactive: true })
})

test('a successful sign-in says it followed a tap; the refresh after it does not', async () => {
  const { signIn } = await import('../src/lib/google-auth.js')
  signIn()
  config.callback({ access_token: 'token', expires_in: 3600 })
  assert.deepEqual(last(), { signedIn: true, interactive: true })
  config.callback({ access_token: 'token-2', expires_in: 3600 })
  assert.deepEqual(last(), { signedIn: true, interactive: false })
})
