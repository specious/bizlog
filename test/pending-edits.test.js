import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// IndexedDB, the Sheet and the outbox are replaced: what's under test is how
// changes fold together while waiting and what each way of failing leads to.
let db
let sheetCalls
let sheetBehavior
let outbox
let backups
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module('idb-keyval', {
  exports: {
    createStore: () => 'store',
    get: async (k) => db.get(k),
    set: async (k, v) => void db.set(k, v),
    del: async (k) => void db.delete(k),
    entries: async () => [...db],
  },
})
class RowChangedError extends Error {}
class RowGoneError extends Error {}
mock.module(url('ledger.js'), {
  exports: {
    RowChangedError,
    RowGoneError,
    sameFields: (_t, a, b) => JSON.stringify(a) === JSON.stringify(b),
    updateLedgerEntry: async (...args) => {
      sheetCalls.push(['update', ...args])
      return sheetBehavior.update?.() ?? { evidenceUrl: 'https://drive.example/new' }
    },
    deleteLedgerEntry: async (...args) => {
      sheetCalls.push(['delete', ...args])
      return sheetBehavior.delete?.()
    },
    findLedgerEntry: async () => sheetBehavior.current ?? null,
  },
})
mock.module(url('outbox.js'), {
  exports: {
    runExclusive: (fn) => fn(),
    listEntries: async () => outbox.items,
    patchEntry: async (id, changes) => outbox.patches.push([id, changes]),
    deleteQueuedEntry: async (id) => outbox.deleted.push(id),
  },
})
mock.module(url('backups.js'), {
  exports: { updateBackup: async (...args) => backups.push(args) },
})
mock.module(url('activity.js'), { exports: { logActivity: () => {} } })
const edits = await import('../src/lib/pending-edits.js')

const business = { id: 'biz', spreadsheetId: 's' }
const fields = (over = {}) => ({ vendor: 'Staples', amount: 10, ...over })
const entry = (over = {}) => ({
  type: 'expense',
  id: 'aaaaaaaa',
  loggedAt: 't0',
  fields: fields(),
  ...over,
})
const sync = (opts) => edits.syncPendingEdits(() => [business], opts)
const only = async () => (await edits.listPendingEdits())[0]

beforeEach(() => {
  db = new Map()
  sheetCalls = []
  sheetBehavior = {}
  outbox = { items: [{ id: 'aaaaaaaa-1111', businessId: 'biz' }], patches: [], deleted: [] }
  backups = []
})

test('an edit is kept with the entry as it was, and further edits fold into it', async () => {
  await edits.queueUpdate({
    businessId: 'biz',
    entry: entry(),
    fields: fields({ vendor: 'Depot' }),
  })
  await edits.queueUpdate({
    businessId: 'biz',
    entry: entry({ fields: fields({ vendor: 'Depot' }) }),
    fields: fields({ vendor: 'Depot', amount: 11 }),
    files: ['f1'],
  })
  await edits.queueUpdate({
    businessId: 'biz',
    entry: entry(),
    fields: fields({ amount: 12 }),
    files: ['f2'],
  })
  const r = await only()
  assert.equal((await edits.listPendingEdits()).length, 1)
  assert.deepEqual(r.baseline.fields, fields(), 'the first baseline is kept')
  assert.deepEqual(r.fields, fields({ amount: 12 }), 'the latest fields win')
  assert.deepEqual(r.files, ['f1', 'f2'], 'files accumulate')
})

test('putting an entry back as it was, with no files, leaves nothing to send', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 99 }) })
  assert.equal(
    await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields() }),
    null,
  )
  assert.equal((await edits.listPendingEdits()).length, 0)
})

test('an entry with no ID cannot be changed offline: there is nothing to find its row by later', async () => {
  await assert.rejects(
    edits.queueUpdate({ businessId: 'biz', entry: entry({ id: null }), fields: fields() }),
    /before entries had IDs/,
  )
  await assert.rejects(edits.queueDelete({ businessId: 'biz', entry: entry({ id: null }) }), /IDs/)
})

test('a delete replaces the edits waiting for the entry, and an edit cannot be added to a delete', async () => {
  await edits.queueUpdate({
    businessId: 'biz',
    entry: entry(),
    fields: fields({ amount: 99 }),
    files: ['f'],
  })
  await edits.queueDelete({ businessId: 'biz', entry: entry() })
  const r = await only()
  assert.deepEqual([r.op, r.files, r.baseline.fields], ['delete', [], fields()])
  await assert.rejects(
    edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 1 }) }),
    /marked for deletion/,
  )
  await edits.cancelPendingEdit('biz', 'aaaaaaaa')
  assert.equal((await edits.listPendingEdits()).length, 0, 'undo takes the delete back')
})

test('a waiting edit is written to the row found by its ID, with its files, and the local record follows', async () => {
  await edits.queueUpdate({
    businessId: 'biz',
    entry: entry(),
    fields: fields({ amount: 12 }),
    files: ['f1'],
  })
  const result = await sync()
  assert.deepEqual(result, { synced: 1, failed: 0, conflicts: 0 })
  const [, , applied, newFields, files] = sheetCalls[0]
  assert.equal(applied.rowNumber, null, 'found by ID, not by a remembered position')
  assert.deepEqual(applied.fields, fields(), 'checked against the baseline')
  assert.deepEqual([newFields, files], [fields({ amount: 12 }), ['f1']])
  assert.equal((await edits.listPendingEdits()).length, 0)
  assert.deepEqual(outbox.patches[0], [
    'aaaaaaaa-1111',
    { fields: fields({ amount: 12 }), evidenceUrl: 'https://drive.example/new', attachments: null },
  ])
  assert.equal(backups[0][0], 'aaaaaaaa-1111')
})

test('a waiting delete removes the row and then the local record', async () => {
  await edits.queueDelete({ businessId: 'biz', entry: entry(), trashFiles: true })
  await sync()
  assert.equal(sheetCalls[0][0], 'delete')
  assert.deepEqual(sheetCalls[0][3], { trashFiles: true })
  assert.deepEqual(outbox.deleted, ['aaaaaaaa-1111'])
})

test('a row someone else changed is not overwritten: the change waits for the person, and is left alone', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 12 }) })
  sheetBehavior.update = () => {
    throw new RowChangedError('changed')
  }
  sheetBehavior.current = { fields: fields({ vendor: 'Changed by accountant' }) }
  assert.deepEqual(await sync(), { synced: 0, failed: 0, conflicts: 1 })
  const r = await only()
  assert.equal(r.status, 'conflict')
  assert.deepEqual(r.conflict.current, fields({ vendor: 'Changed by accountant' }))
  assert.deepEqual(outbox.patches, [])

  sheetCalls = []
  await sync({ force: true })
  assert.deepEqual(sheetCalls, [], 'not tried again until the person decides')
})

test('keeping mine over the Sheet’s version tries again against the Sheet’s row', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 12 }) })
  sheetBehavior.update = () => {
    throw new RowChangedError('changed')
  }
  sheetBehavior.current = { fields: fields({ vendor: 'Theirs' }) }
  await sync()
  sheetBehavior.update = undefined
  await edits.keepMineOverSheet('biz', 'aaaaaaaa')
  sheetCalls = []
  assert.deepEqual(await sync(), { synced: 1, failed: 0, conflicts: 0 })
  assert.deepEqual(
    sheetCalls[0][2].fields,
    fields({ vendor: 'Theirs' }),
    'checked against theirs now',
  )
})

test('a change the Sheet already has (an earlier attempt that was cut off) is finished, not a conflict', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 12 }) })
  sheetBehavior.update = () => {
    throw new RowChangedError('changed')
  }
  sheetBehavior.current = { fields: fields({ amount: 12 }), evidenceUrl: 'u' }
  assert.deepEqual(await sync(), { synced: 1, failed: 0, conflicts: 0 })
})

test('a row deleted in the Sheet: an edit has nothing to change, a delete is already done', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 12 }) })
  sheetBehavior.update = () => {
    throw new RowGoneError('gone')
  }
  await sync()
  const r = await only()
  assert.deepEqual([r.status, r.conflict.gone], ['conflict', true])
  await assert.rejects(edits.keepMineOverSheet('biz', 'aaaaaaaa'), /no row to change/)
  await edits.cancelPendingEdit('biz', 'aaaaaaaa')

  await edits.queueDelete({ businessId: 'biz', entry: entry() })
  sheetBehavior.delete = () => {
    throw new RowGoneError('gone')
  }
  assert.deepEqual(await sync(), { synced: 1, failed: 0, conflicts: 0 })
})

test('a failure (offline, say) is kept to try again, up to a limit that a tap on Retry lifts', async () => {
  await edits.queueUpdate({ businessId: 'biz', entry: entry(), fields: fields({ amount: 12 }) })
  sheetBehavior.update = () => {
    throw new Error('offline')
  }
  for (let i = 0; i < 5; i++) await sync()
  let r = await only()
  assert.deepEqual([r.status, r.attempts, r.error], ['error', 5, 'offline'])
  sheetCalls = []
  await sync()
  assert.deepEqual(sheetCalls, [], 'stops trying by itself')
  await sync({ force: true })
  assert.equal(sheetCalls.length, 1)
  sheetBehavior.update = undefined
  await edits.retryPendingEdits()
  assert.equal((await sync()).synced, 1)
})

test('a change for a business that has been removed is an error, not lost', async () => {
  await edits.queueUpdate({ businessId: 'gone', entry: entry(), fields: fields({ amount: 12 }) })
  assert.deepEqual(await sync(), { synced: 0, failed: 1, conflicts: 0 })
  assert.match((await only()).error, /removed from configuration/)
})
