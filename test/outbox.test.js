import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

//
// The offline queue, end to end, with everything it talks to swapped for
// something in memory: IndexedDB for a Map, Google for a list of what was sent.
// What's under test is how an entry travels from "logged" to "in the Sheet" — to
// the right tab, with the right row, retried safely — not Google or the browser.
//
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href

const stores = new Map()
const storeOf = (s) => {
  if (!stores.has(s)) stores.set(s, new Map())
  return stores.get(s)
}
mock.module('idb-keyval', {
  exports: {
    createStore: (db, name) => `${db}/${name}`,
    get: async (key, store) => storeOf(store).get(key),
    set: async (key, value, store) => void storeOf(store).set(key, value),
    del: async (key, store) => void storeOf(store).delete(key),
    keys: async (store) => [...storeOf(store).keys()],
    entries: async (store) => [...storeOf(store).entries()],
  },
})

let sent
let existingRows
let appendError
let uploads
mock.module(url('google-api.js'), {
  exports: {
    appendRow: async (spreadsheetId, tab, row) => {
      if (appendError) throw appendError
      sent.push({ spreadsheetId, tab, row })
    },
  },
})
mock.module(url('ledger.js'), {
  exports: {
    findLedgerEntry: async (_business, type, id) =>
      existingRows.some((r) => r.type === type && r.id === id) ? { id } : null,
  },
})
mock.module(url('evidence.js'), {
  exports: {
    evidenceFolderId: (_b, type) => `folder-for-${type}`,
    uploadEvidenceSet: async (...args) => {
      uploads.push(args)
      return 'https://drive.example/file'
    },
  },
})
mock.module(url('thumbnails.js'), {
  exports: { describeAttachments: async (files) => files.map(() => ({})) },
})
mock.module(url('activity.js'), { exports: { logActivity: async () => {} } })
mock.module(url('persist-storage.js'), { exports: { requestPersistentStorage: () => {} } })
mock.module(url('ledger-cache.js'), { exports: { clearLedgerCache: async () => {} } })
mock.module(url('backups.js'), {
  exports: {
    backupsEnabled: () => false,
    deleteBackup: async () => {},
    deleteBackups: async () => {},
    getBackup: async () => null,
    listBackups: async () => [],
    saveBackup: async () => true,
  },
})
const outbox = await import('../src/lib/outbox.js')

const business = { id: 'b1', name: 'Acme', spreadsheetId: 'SHEET' }

beforeEach(() => {
  stores.clear()
  sent = []
  existingRows = []
  appendError = null
  uploads = []
})

const incomeFields = {
  date: '2026-03-10',
  payer: 'Acme Corp',
  amount: '1500',
  kind: 'Client or customer payment',
  receivedVia: 'Bank transfer',
  form: '1099-NEC',
  description: '',
  notes: '',
}

test('income is queued, sent to the Income tab as its own kind of row, and marked synced', async () => {
  const item = await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'income',
    fields: incomeFields,
    files: [],
  })
  assert.equal((await outbox.listEntries()).length, 1)
  const result = await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(result, { synced: 1, failed: 0 })

  assert.equal(sent.length, 1)
  assert.equal(sent[0].tab, 'Income')
  assert.equal(sent[0].spreadsheetId, 'SHEET')
  assert.equal(sent[0].row[1], "'Acme Corp")
  assert.equal(sent[0].row[2], 1500)
  assert.equal(sent[0].row[9], `'${item.id.slice(0, 8)}`, 'the short Entry ID')
  assert.equal(uploads.length, 0, 'income has no files to upload')
  const [after] = await outbox.listEntries()
  assert.equal(after.status, 'synced')
})

test('Logged At is when it was logged, not when it reached the Sheet', async () => {
  const item = await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'income',
    fields: incomeFields,
    files: [],
  })
  await outbox.syncOutbox([business], { force: true })
  assert.equal(sent[0].row[8], `'${item.createdAt}`)
})

test('an expense still goes to Expenses and a trip to Mileage', async () => {
  await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'expense',
    fields: {
      date: '2026-03-10',
      vendor: 'Office Depot',
      amount: '12.5',
      category: 'Supplies',
      paymentMethod: 'Card',
      description: '',
      notes: '',
    },
    files: [],
  })
  await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'mileage',
    fields: {
      date: '2026-03-10',
      from: 'a',
      to: 'b',
      purpose: '',
      miles: '10',
      rate: '0.7',
      notes: '',
    },
    files: [],
  })
  await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(sent.map((s) => s.tab).sort(), ['Expenses', 'Mileage'])
})

test('a failed send is not lost: the entry waits as an error and goes out on retry', async () => {
  await outbox.enqueueEntry({ businessId: 'b1', type: 'income', fields: incomeFields, files: [] })
  appendError = Object.assign(new Error('boom'), { transient: true })
  const first = await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(first, { synced: 0, failed: 1 })
  assert.equal((await outbox.listEntries())[0].status, 'error')
  assert.equal(sent.length, 0)

  appendError = null
  const second = await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(second, { synced: 1, failed: 0 })
  assert.equal(sent.length, 1)
})

test('a retry after a lost response checks for the row by its ID and does not add it twice', async () => {
  const item = await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'income',
    fields: incomeFields,
    files: [],
  })
  appendError = Object.assign(new Error('response lost'), { transient: true })
  await outbox.syncOutbox([business], { force: true })
  // The row did reach the Sheet; only the answer was lost.
  existingRows.push({ type: 'income', id: item.id.slice(0, 8) })
  appendError = null
  const result = await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(result, { synced: 1, failed: 0 })
  assert.equal(sent.length, 0, 'it was already there, so it is not sent again')
})

test('an entry for a business that was removed waits as an error instead of being sent anywhere', async () => {
  await outbox.enqueueEntry({ businessId: 'gone', type: 'income', fields: incomeFields, files: [] })
  const result = await outbox.syncOutbox([business], { force: true })
  assert.deepEqual(result, { synced: 0, failed: 1 })
  assert.equal(sent.length, 0)
})

test('an edit to an entry that has not synced changes the queued record, once', async () => {
  const item = await outbox.enqueueEntry({
    businessId: 'b1',
    type: 'income',
    fields: incomeFields,
    files: [],
  })
  await outbox.updateQueuedEntry(item.id, { fields: { ...incomeFields, amount: '1600' } })
  await outbox.syncOutbox([business], { force: true })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].row[2], 1600)
})
