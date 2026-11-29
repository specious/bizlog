import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installMode, manualSteps, platformOf } from '../src/lib/install.js'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const PIXEL =
  'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

test('an iPhone and an iPad are told apart from a Mac, and Android from a computer', () => {
  assert.equal(platformOf({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5 }), 'ios')
  // An iPad asking for the desktop site says it's a Mac, but has a touch screen.
  assert.equal(
    platformOf({ userAgent: MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 5 }),
    'ios',
  )
  assert.equal(
    platformOf({ userAgent: MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 0 }),
    'desktop',
  )
  assert.equal(
    platformOf({ userAgent: PIXEL, platform: 'Linux armv81', maxTouchPoints: 5 }),
    'android',
  )
  assert.equal(platformOf({ userAgent: WINDOWS, platform: 'Win32', maxTouchPoints: 0 }), 'desktop')
  assert.equal(platformOf({}), 'desktop')
})

test('a running app has nothing to install, however it got installed', () => {
  assert.equal(installMode({ standalone: true }), 'installed')
  assert.equal(installMode({ installed: true }), 'installed')
  // Even if the browser were to offer again, an app already open as one isn't asked.
  assert.equal(installMode({ standalone: true, canPrompt: true }), 'installed')
})

test('the button is offered only when the browser has said it will work', () => {
  assert.equal(installMode({ canPrompt: true }), 'prompt')
  assert.equal(installMode({ canPrompt: false }), 'manual')
  assert.equal(installMode(), 'manual')
})

test('every kind of device is told where to look, and never promised a button', () => {
  for (const platform of ['ios', 'android', 'desktop']) {
    assert.ok(manualSteps(platform).length > 20, platform)
  }
  assert.match(manualSteps('ios'), /Add to Home Screen/)
  assert.match(manualSteps('android'), /Install app/)
  assert.match(manualSteps('desktop'), /Firefox/)
})
