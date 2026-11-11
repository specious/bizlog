import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// The local store, the Sheet and Drive are swapped for recorders: what's
// under test is the order of operations and what each failure says.
let calls
let stored
let failOn
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
const step =
  (name, fn) =>
  async (...args) => {
    calls.push(name)
    if (failOn === name) throw new Error('boom')
    return fn?.(...args)
  }
mock.module(url('outbox.js'), {
  exports: {
    getEntry: async () => stored,
    deleteQueuedEntry: step('local'),
  },
})
mock.module(url('ledger.js'), {
  exports: {
    deleteLedgerEntry: step('row'),
    findLedgerEntry: async (_b, _t, id) => (id === 'there' ? { rowNumber: 5 } : null),
  },
})
mock.module(url('evidence.js'), { exports: { trashEvidence: step('files') } })
mock.module(url('id.js'), { exports: { shortId: (id) => id } })
const { deleteEntry, deleteSituation, locateSheetEntry } =
  await import('../src/lib/delete-entry.js')

const business = { name: 'Acme' }
const item = { id: 'e1', type: 'expense', status: 'pending' }
const row = { rowNumber: 5 }

beforeEach(() => {
  calls = []
  failOn = null
  stored = { ...item }
})

test('an unsent entry is only cleared from this device', async () => {
  await deleteEntry(business, item, { situation: 'unsent', trashFiles: false })
  assert.deepEqual(calls, ['local'])
})

test('files go before the local record, so a failure leaves the entry to retry', async () => {
  await deleteEntry(business, item, { situation: 'unsent', trashFiles: true, evidenceUrl: 'u' })
  assert.deepEqual(calls, ['files', 'local'])

  calls = []
  failOn = 'files'
  await assert.rejects(
    deleteEntry(business, item, { situation: 'unsent', trashFiles: true, evidenceUrl: 'u' }),
    /Couldn't delete: boom/,
  )
  assert.deepEqual(calls, ['files'])
})

test('a synced entry loses its row first, and the row deletes its own files', async () => {
  stored = { ...item, status: 'synced' }
  await deleteEntry(business, stored, { situation: 'in-sheet', sheetEntry: row, trashFiles: true })
  assert.deepEqual(calls, ['row', 'local'])
})

test('a failed row delete leaves the local record alone', async () => {
  stored = { ...item, status: 'synced' }
  failOn = 'row'
  await assert.rejects(
    deleteEntry(business, stored, { situation: 'in-sheet', sheetEntry: row }),
    /Couldn't delete: boom/,
  )
  assert.deepEqual(calls, ['row'])
})

test('a row gone but a local failure says the row is gone', async () => {
  stored = { ...item, status: 'synced' }
  failOn = 'local'
  await assert.rejects(
    deleteEntry(business, stored, { situation: 'in-sheet', sheetEntry: row }),
    /row is gone from your Sheet/,
  )
})

test('an entry whose row is already gone only has its record cleared', async () => {
  stored = { ...item, status: 'synced' }
  await deleteEntry(business, stored, { situation: 'gone', trashFiles: false })
  assert.deepEqual(calls, ['local'])
})

test('nothing is deleted if what was asked about is no longer true', async () => {
  stored = { ...item, status: 'synced' }
  await assert.rejects(
    deleteEntry(business, item, { situation: 'unsent' }),
    /changed while you were deciding/,
  )
  stored = { ...item, status: 'pending' }
  await assert.rejects(
    deleteEntry(business, item, { situation: 'in-sheet', sheetEntry: row }),
    /changed while you were deciding/,
  )
  stored = { ...item, status: 'syncing' }
  await assert.rejects(deleteEntry(business, item, { situation: 'unsent' }), /syncing right now/)
  stored = undefined
  await assert.rejects(deleteEntry(business, item, { situation: 'unsent' }), /no longer on this/)
  assert.deepEqual(calls, [])
})

test('an in-sheet delete without its row refuses rather than guessing', async () => {
  stored = { ...item, status: 'synced' }
  await assert.rejects(
    deleteEntry(business, stored, { situation: 'in-sheet' }),
    /being checked again/,
  )
  assert.deepEqual(calls, [])
})

test('the Sheet is only asked about entries that have synced and can be reached', async () => {
  const synced = { ...item, id: 'there', status: 'synced' }
  const ok = { online: true, signedIn: true }
  assert.deepEqual(await locateSheetEntry(business, item, ok), { phase: 'unsent' })
  assert.equal((await locateSheetEntry(business, synced, ok)).phase, 'found')
  assert.equal((await locateSheetEntry(business, { ...synced, id: 'other' }, ok)).phase, 'missing')
  assert.match(
    (await locateSheetEntry(business, synced, { online: false, signedIn: true })).reason,
    /offline/,
  )
  assert.match(
    (await locateSheetEntry(business, synced, { online: true, signedIn: false })).reason,
    /Sign in/,
  )
})

test('situations follow from where the entry was found', () => {
  assert.equal(deleteSituation({ phase: 'unsent' }), 'unsent')
  assert.equal(deleteSituation({ phase: 'found' }), 'in-sheet')
  assert.equal(deleteSituation({ phase: 'missing' }), 'gone')
})
