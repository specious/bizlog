import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// IndexedDB, one map per database, and the outbox.
const dbs = new Map()
const table = (name) => {
  if (!dbs.has(name)) dbs.set(name, new Map())
  return dbs.get(name)
}
mock.module('idb-keyval', {
  exports: {
    createStore: (name) => name,
    get: async (key, name) => table(name).get(key),
    set: async (key, value, name) => void table(name).set(key, value),
    del: async (key, name) => void table(name).delete(key),
    entries: async (name) => [...table(name)],
    keys: async (name) => [...table(name).keys()],
    clear: async (name) => table(name).clear(),
  },
})
let outbox
let forgotten
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('outbox.js'), {
  exports: {
    listEntries: async () => outbox,
    deleteEntriesForBusiness: async (id) => {
      if (forgotten === 'broken') throw new Error('storage refused')
      forgotten.push(id)
    },
    deleteQueuedEntry: async () => {},
    patchEntry: async () => {},
    runExclusive: (fn) => fn(),
  },
})
mock.module(url('ledger.js'), {
  exports: {
    RowChangedError: Error,
    RowGoneError: Error,
    sameFields: () => false,
    updateLedgerEntry: async () => {},
    deleteLedgerEntry: async () => {},
    findLedgerEntry: async () => null,
  },
})
const { businessesWithWork, forgetBusiness, forgetOldSheet, unfinishedWork } =
  await import('../src/lib/business-data.js')
const { addCards, doneKeys, leftOutKeys, listCards, markDone, markLeftOut } =
  await import('../src/lib/catch-up-store.js')
const { listPendingEdits } = await import('../src/lib/pending-edits.js')
const { countDrafts } = await import('../src/lib/drafts.js')

const file = new File([new Uint8Array([1])], 'r.jpg')
const card = (id, businessId, files = []) => ({ id, businessId, order: 1, files, data: {} })
const change = (businessId, entryId, files = []) =>
  table('bizlog-edits').set(`${businessId}:${entryId}`, {
    key: `${businessId}:${entryId}`,
    businessId,
    entryId,
    files,
    createdAt: entryId,
  })
const draft = (businessId, kind) =>
  table('bizlog-drafts').set(`${businessId}:${kind}`, { businessId, kind })

beforeEach(async () => {
  dbs.clear()
  outbox = [
    { businessId: 'gone', status: 'pending' },
    { businessId: 'gone', status: 'synced' },
    { businessId: 'sent', status: 'synced' },
  ]
  forgotten = []
  await addCards([card('a', 'gone', [file, file]), card('b', 'gone'), card('c', 'kept')])
  await markDone('gone', 'k1')
  await markLeftOut('gone', ['k2'])
  await markDone('kept', 'k3')
  change('gone', 'e1', [file])
  change('gone', 'e2')
  change('kept', 'e3')
  draft('gone', 'expense')
  draft('kept', 'trip')
})

test('what would be lost with a business is counted', async () => {
  assert.deepEqual(await unfinishedWork('gone'), {
    unsent: 1,
    changes: 2,
    changeFiles: 1,
    cards: 2,
    cardFiles: 2,
    drafts: 1,
  })
  assert.equal(
    Object.values(await unfinishedWork('nobody')).every((n) => n === 0),
    true,
  )
})

test('removing a business forgets all of it, and nothing of another’s', async () => {
  await forgetBusiness('gone')
  assert.deepEqual(forgotten, ['gone'])
  assert.deepEqual(await listCards('gone'), [])
  assert.deepEqual([...(await doneKeys('gone'))], [])
  assert.deepEqual([...(await leftOutKeys('gone'))], [])
  assert.deepEqual(await listPendingEdits('gone'), [])
  assert.equal(await countDrafts('gone'), 0)
  assert.equal((await listCards('kept')).length, 1)
  assert.equal((await listPendingEdits('kept')).length, 1)
  assert.equal(await countDrafts('kept'), 1)
  assert.deepEqual([...(await doneKeys('kept'))], ['k3'])
})

test('one part failing doesn’t leave the others behind, and is said', async () => {
  forgotten = 'broken'
  await assert.rejects(forgetBusiness('gone'), /storage refused/)
  assert.deepEqual(await listCards('gone'), [])
  assert.equal(await countDrafts('gone'), 0)
})

test('starting over drops changes and logged lines, and keeps cards and choices', async () => {
  await forgetOldSheet('gone')
  assert.deepEqual(await listPendingEdits('gone'), [])
  assert.deepEqual([...(await doneKeys('gone'))], [])
  assert.deepEqual([...(await leftOutKeys('gone'))], ['k2'])
  assert.equal((await listCards('gone')).length, 2)
  assert.equal(await countDrafts('gone'), 1)
})

test('a business with anything not in its Sheet is one to keep', async () => {
  assert.deepEqual([...(await businessesWithWork())].sort(), ['gone', 'kept'])
  dbs.clear()
  outbox = [{ businessId: 'sent', status: 'synced' }]
  draft('drafting', 'expense')
  assert.deepEqual([...(await businessesWithWork())], [], 'a draft alone doesn’t count')
  change('edited', 'e1')
  assert.deepEqual([...(await businessesWithWork())], ['edited'])
})
