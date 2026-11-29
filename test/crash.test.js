import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCrashReport, describeUnsent } from '../src/lib/crash.js'

test('says plainly that nothing is waiting when nothing is', () => {
  assert.match(describeUnsent({ entries: 0, changes: 0 }), /Everything you’ve saved is safe/)
})

test('uses the real number of entries waiting, singular and plural', () => {
  assert.match(describeUnsent({ entries: 1, changes: 0 }), /Your 1 entry still waiting .* is safe/)
  assert.match(
    describeUnsent({ entries: 3, changes: 0 }),
    /Your 3 entries still waiting .* are safe/,
  )
})

test('counts waiting changes to entries in the Sheet too', () => {
  assert.match(describeUnsent({ entries: 2, changes: 1 }), /2 entries and 1 change/)
  assert.match(describeUnsent({ entries: 0, changes: 2 }), /Your 2 changes/)
})

test('when the device cannot be asked, it still reassures without inventing numbers', () => {
  const text = describeUnsent(null)
  assert.doesNotMatch(text, /\d/)
  assert.match(text, /Nothing is deleted/)
})

test('the report names the error, the screen and the browser, and keeps the stack short', () => {
  const error = new TypeError('x is not a function')
  error.stack = Array.from({ length: 40 }, (_, i) => `at frame${i}`).join('\n')
  const report = buildCrashReport(error, {
    now: new Date('2026-11-11T10:00:00Z'),
    userAgent: 'TestBrowser/1',
    path: '/bizlog/ledger',
  })
  assert.match(report, /2026-11-11T10:00:00.000Z/)
  assert.match(report, /Screen: \/bizlog\/ledger/)
  assert.match(report, /Error: TypeError: x is not a function/)
  assert.match(report, /Browser: TestBrowser\/1/)
  assert.ok(report.split('\n').length < 25)
})

test('the report says which build it came from, or that it does not know', () => {
  assert.match(
    buildCrashReport(new Error('x'), { version: '0.0.0-dev-a1b2c3d' }),
    /^Version: 0\.0\.0-dev-a1b2c3d$/m,
  )
  assert.match(buildCrashReport(new Error('x')), /^Version: unknown$/m)
})

test('copes with a thrown value that is not an Error', () => {
  assert.match(buildCrashReport('plain string'), /Error: Error: plain string/)
  assert.match(buildCrashReport(undefined), /Unknown error/)
})
