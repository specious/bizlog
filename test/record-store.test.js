import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// The Sheet is replaced by an in-memory one (see vehicle-store.test.js): what's
// under test is how rows are found, checked and written, not Google.
let rows
let writes
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('google-api.js'), {
  exports: {
    ensureTabReady: async () => {},
    tabExists: async () => true,
    fetchTabValues: async () => rows.map((r) => [...r]),
    fetchRow: async (_id, _tab, rowNumber) => ({ main: rows[rowNumber - 2] ?? [], formulas: [] }),
    fetchColumn: async (_id, _tab, index) => rows.map((r) => r[index] ?? ''),
    appendRow: async (_id, _tab, row) => {
      writes.push(['append'])
      rows.push([...row])
    },
    updateTabRow: async (_id, _tab, rowNumber, values) => {
      writes.push(['update', rowNumber])
      rows[rowNumber - 2] = [...values]
    },
    deleteTabRow: async (_id, _tab, rowNumber) => {
      writes.push(['delete', rowNumber])
      rows.splice(rowNumber - 2, 1)
    },
  },
})
const { createRecordStore, DuplicateRecordError } = await import('../src/lib/record-store.js')
const { RowChangedError } = await import('../src/lib/row-errors.js')

// A tiny kind of record: [amount, note, loggedAt, id, editedAt].
const store = createRecordStore({
  tab: 'Things',
  columns: 5,
  idColumn: 3,
  parse: (row, rowNumber) => ({
    rowNumber,
    id: row[3] ? String(row[3]) : null,
    loggedAt: String(row[2] ?? ''),
    editedAt: String(row[4] ?? ''),
    fields: { amount: Number(row[0]) || 0, note: String(row[1] ?? '') },
  }),
  build: (f, id, loggedAt, editedAt = '') => [f.amount, f.note, loggedAt, id, editedAt],
  same: (a, b) => Number(a.amount) === Number(b.amount) && a.note === b.note,
  isBlank: (r) => !r.id && !r.fields.amount,
  sort: (a, b) => a.fields.amount - b.fields.amount,
})
const business = { spreadsheetId: 's' }

beforeEach(() => {
  rows = []
  writes = []
})

test('a new record is added once, however many times the same attempt is made', async () => {
  const first = await store.save(business, { amount: 5, note: 'a' }, null, { id: 'idaaaaaa' })
  // The answer was lost, so the form tries again with the same ID.
  const again = await store.save(business, { amount: 5, note: 'a' }, null, { id: 'idaaaaaa' })
  assert.equal(rows.length, 1)
  assert.equal(again.id, first.id)
  assert.equal(writes.filter((w) => w[0] === 'append').length, 1)
})

test('two different records with nothing to tell them apart are two records', async () => {
  await store.save(business, { amount: 5, note: 'a' }, null, { id: 'id000001' })
  await store.save(business, { amount: 5, note: 'a' }, null, { id: 'id000002' })
  assert.equal(rows.length, 2, 'the same payment twice in a day is allowed')
})

test('a record with no ID given gets one', async () => {
  const saved = await store.save(business, { amount: 5, note: 'a' })
  assert.equal(saved.id.length, 8)
  assert.equal(rows[0][3], saved.id)
})

test('records come back in the order the definition says, blank rows left out', async () => {
  rows = [[9, 'z', 't', 'id000009', ''], [], [1, 'a', 't', 'id000001', '']]
  const all = await store.fetch(business)
  assert.deepEqual(
    all.map((r) => r.fields.amount),
    [1, 9],
  )
})

test('a change is refused when the row was changed in the Sheet meanwhile', async () => {
  rows = [[5, 'a', 't0', 'id000001', '']]
  const [existing] = await store.fetch(business)
  rows[0][0] = 99
  await assert.rejects(
    () => store.save(business, { amount: 6, note: 'a' }, existing),
    RowChangedError,
  )
  assert.equal(rows[0][0], 99)
})

test('a definition with a key refuses a second record with the same key', async () => {
  const keyed = createRecordStore({
    tab: 'Things',
    columns: 5,
    idColumn: 3,
    parse: (row, rowNumber) => ({
      rowNumber,
      id: row[3] ? String(row[3]) : null,
      loggedAt: '',
      editedAt: String(row[4] ?? ''),
      fields: { amount: Number(row[0]) || 0, note: String(row[1] ?? '') },
    }),
    build: (f, id, loggedAt) => [f.amount, f.note, loggedAt, id, ''],
    same: (a, b) => a.amount === b.amount && a.note === b.note,
    isBlank: () => false,
    sort: () => 0,
    keyOf: (f) => f.note,
    duplicateMessage: (f) => `already have ${f.note}`,
  })
  await keyed.save(business, { amount: 1, note: 'x' }, null, { id: 'id000001' })
  await assert.rejects(
    () => keyed.save(business, { amount: 2, note: 'x' }, null, { id: 'id000002' }),
    DuplicateRecordError,
  )
  assert.equal(rows.length, 1)
})
