import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  accountHint,
  diagnose,
  heldNote,
  restoreTargets,
  rolesToCheck,
} from '../src/lib/storage-health.js'

const business = {
  name: 'Acme',
  spreadsheetId: 'S',
  driveFolderId: 'F',
  expensesFolderId: 'E',
  tripsFolderId: 'T',
}
const ok = { state: 'ok' }
const gone = { state: 'missing' }
const bin = (explicitlyTrashed = false) => ({ state: 'trashed', explicitlyTrashed })
const all = (state) => ({ sheet: state, folder: state, expenses: state, trips: state })

test('everything in place is fine', () => {
  const d = diagnose(business, all(ok), ['Expenses', 'Mileage'])
  assert.equal(d.status, 'ok')
})

test('a check that could not be answered is not an accusation', () => {
  const d = diagnose(business, { ...all(ok), sheet: { state: 'unknown' } })
  assert.equal(d.status, 'unknown')
})

test('a trashed business folder is recoverable, and says so', () => {
  const d = diagnose(business, {
    sheet: bin(),
    folder: bin(true),
    expenses: bin(),
    trips: bin(),
  })
  assert.equal(d.status, 'problem')
  assert.equal(d.kind, 'trashed')
  assert.equal(d.tone, 'warn')
  assert.equal(d.title, 'Your business is in the Drive trash')
  assert.deepEqual(d.restorable, ['folder'])
  assert.deepEqual(d.recreatable, [])
})

test('only part trashed names which part', () => {
  const d = diagnose(business, { ...all(ok), sheet: bin(true) })
  assert.equal(d.kind, 'trashed')
  assert.equal(d.title, 'The sheet is in the Drive trash')
})

test('everything gone for good is an error, with the account as a suspect', () => {
  const d = diagnose(business, all(gone))
  assert.equal(d.kind, 'missing')
  assert.equal(d.tone, 'error')
  assert.deepEqual(d.recreatable.sort(), ['expenses', 'folder', 'sheet', 'trips'])
  assert.match(accountHint(d, 'me@example.com'), /signed in as me@example.com/)
})

test('one missing folder is named, and the rest is left alone', () => {
  const d = diagnose(business, { ...all(ok), trips: gone })
  assert.equal(d.title, 'The trips folder is gone from Drive')
  assert.deepEqual(d.recreatable, ['trips'])
  assert.equal(accountHint(d, 'me@example.com'), null)
})

test('some trashed and some gone is its own case', () => {
  const d = diagnose(business, { ...all(ok), sheet: gone, folder: bin(true) })
  assert.equal(d.kind, 'partial')
  assert.deepEqual(d.restorable, ['folder'])
  assert.deepEqual(d.recreatable, ['sheet'])
})

test('a Sheet that lost a tab is a problem even though Drive has it', () => {
  const d = diagnose(business, all(ok), ['Expenses'])
  assert.equal(d.kind, 'tabs')
  assert.deepEqual(d.missingTabs, ['Mileage'])
  assert.match(d.title, /missing its Mileage tab/)
})

test('tabs that could not be read are not reported missing', () => {
  assert.equal(diagnose(business, all(ok), null).status, 'ok')
})

test('a folder the business never had an ID for is reported as not set up, and fixable', () => {
  const old = { name: 'Acme', spreadsheetId: 'S', driveFolderId: 'F', tripsFolderId: 'T' }
  assert.deepEqual(rolesToCheck(old), ['sheet', 'folder', 'trips'])
  const d = diagnose(old, {
    sheet: ok,
    folder: ok,
    expenses: { state: 'missing', unset: true },
    trips: ok,
  })
  assert.equal(d.status, 'problem')
  assert.equal(d.kind, 'missing')
  assert.equal(d.title, 'The expenses folder hasn’t been set up')
  assert.deepEqual(d.recreatable, ['expenses'])
  assert.equal(d.everything, false)
})

test('restoring goes for what was trashed directly, else tries what it can', () => {
  const roles = ['sheet', 'folder', 'expenses', 'trips']
  const direct = { sheet: bin(), folder: bin(true), expenses: bin(), trips: bin() }
  assert.deepEqual(restoreTargets(direct, roles), ['folder'])
  // Trashed only through a parent we don't track: try them all.
  const viaParent = { sheet: bin(), folder: bin(), expenses: bin(), trips: bin() }
  assert.deepEqual(restoreTargets(viaParent, roles), roles)
})

test('the reassurance counts what the device is holding', () => {
  assert.equal(heldNote({ pending: 0, syncing: 0, failed: 0 }), null)
  assert.match(heldNote({ pending: 1, syncing: 0, failed: 0 }), /^1 entry on this device is safe/)
  assert.match(
    heldNote({ pending: 2, syncing: 0, failed: 1 }),
    /^3 entries on this device are safe/,
  )
})
