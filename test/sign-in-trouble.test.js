import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeSignInTrouble } from '../src/lib/sign-in-trouble.js'

test('a blocked window says what to change, not that something is misconfigured', () => {
  const t = describeSignInTrouble('popup_failed_to_open')
  assert.match(t.title, /blocked/)
  assert.match(t.detail, /pop-ups/)
  assert.doesNotMatch(t.detail, /Client ID/)
})

test('a closed window is not blamed on the setup, but the setup is named for those who need it', () => {
  const t = describeSignInTrouble('popup_closed')
  // Someone who closed it themselves is told to just tap again…
  assert.match(t.detail, /closed it yourself, just tap Sign in again/)
  // …and someone who saw Google's error page is told what it usually is.
  for (const name of ['origin_mismatch', 'invalid_client', 'access_denied']) {
    assert.match(t.detail, new RegExp(name))
  }
  assert.match(t.detail, /Troubleshooting/)
})

test('any other outcome is named without a guess at the cause', () => {
  assert.match(describeSignInTrouble('access_denied').detail, /\(access_denied\)/)
  assert.doesNotMatch(describeSignInTrouble('unknown').detail, /\(unknown\)/)
  assert.doesNotMatch(describeSignInTrouble(undefined).detail, /undefined/)
})

test('every outcome has a short form for a toast, and it is short', () => {
  for (const type of ['popup_failed_to_open', 'popup_closed', 'unknown', 'access_denied', null]) {
    const t = describeSignInTrouble(type)
    assert.ok(t.title && t.detail && t.short, String(type))
    assert.ok(t.short.length <= 130, `${type}: ${t.short.length} characters`)
  }
})
