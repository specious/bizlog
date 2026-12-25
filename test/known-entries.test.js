import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let outbox
let cache
let backups
let edits
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('outbox.js'), { exports: { listEntries: async () => outbox } })
mock.module(url('ledger-cache.js'), { exports: { loadLedgerCache: async () => cache } })
mock.module(url('backups.js'), { exports: { listBackups: async () => backups } })
mock.module(url('pending-edits.js'), { exports: { listPendingEdits: async () => edits } })
const { checkForDuplicates, knownEntries } = await import('../src/lib/known-entries.js')

const business = { id: 'biz' }
const fields = (over = {}) => ({
  date: '2026-09-18',
  vendor: 'Office Depot',
  amount: 12.5,
  description: 'paper',
  ...over,
})
const bytes = (...n) => new File([new Uint8Array(n)], 'r.pdf')

beforeEach(() => {
  outbox = []
  cache = null
  backups = []
  edits = []
})

test('entries are gathered from the outbox, the last Ledger read and the backups, once each', async () => {
  outbox = [
    {
      id: 'aaaaaaaa-1',
      businessId: 'biz',
      type: 'expense',
      fields: fields(),
      createdAt: 't',
      status: 'pending',
    },
    { id: 'zzzzzzzz-1', businessId: 'other', type: 'expense', fields: fields(), createdAt: 't' },
  ]
  cache = {
    entries: [
      {
        id: 'aaaaaaaa',
        type: 'expense',
        fields: fields({ amount: 99 }),
        loggedAt: 't',
        hasEvidence: true,
      },
      { id: null, type: 'expense', fields: fields() },
    ],
  }
  backups = [
    {
      id: 'bbbbbbbb-2',
      type: 'expense',
      fields: fields({ vendor: 'Staples' }),
      createdAt: 't',
      hadFiles: true,
      files: [],
    },
  ]
  const known = await knownEntries(business)
  assert.deepEqual(known.map((k) => k.id).sort(), ['aaaaaaaa', 'bbbbbbbb'])
  const a = known.find((k) => k.id === 'aaaaaaaa')
  assert.equal(a.fields.amount, 12.5, 'the outbox’s copy is the freshest')
  assert.equal(a.hasReceipt, true, 'but a receipt known from any place counts')
})

test('a new entry is checked against what this device knows, and against files already held', async () => {
  cache = { entries: [{ id: 'cccccccc', type: 'expense', fields: fields(), loggedAt: 't' }] }
  const found = await checkForDuplicates(business, { type: 'expense', fields: fields() })
  assert.deepEqual(
    found.map((f) => [f.entry.id, f.level]),
    [['cccccccc', 'likely']],
  )

  backups = [
    {
      id: 'dddddddd-1',
      type: 'expense',
      fields: fields({ vendor: 'Elsewhere', amount: 1, date: '2020-01-01' }),
      createdAt: 't',
      hadFiles: true,
      files: [bytes(1, 2, 3)],
    },
  ]
  cache = null
  const byFile = await checkForDuplicates(
    business,
    { type: 'expense', fields: fields({ vendor: 'New', amount: 5 }) },
    { files: [bytes(1, 2, 3)] },
  )
  assert.deepEqual(
    byFile.map((f) => [f.entry.id, f.level, f.sameFile]),
    [['dddddddd', 'likely', true]],
  )
})

test('the entry being edited is not a duplicate of itself', async () => {
  cache = { entries: [{ id: 'cccccccc', type: 'expense', fields: fields(), loggedAt: 't' }] }
  assert.deepEqual(
    await checkForDuplicates(
      business,
      { type: 'expense', fields: fields() },
      { excludeId: 'cccccccc' },
    ),
    [],
  )
})

test('a change waiting to be sent is how the entry reads, and a waiting file is a receipt', async () => {
  cache = {
    entries: [
      { id: 'cccccccc', type: 'expense', fields: fields(), loggedAt: 't' },
      { id: 'dddddddd', type: 'expense', fields: fields(), loggedAt: 't' },
      { id: 'eeeeeeee', type: 'expense', fields: fields(), loggedAt: 't' },
    ],
  }
  edits = [
    {
      entryId: 'cccccccc',
      op: 'update',
      status: 'pending',
      fields: fields({ amount: 20 }),
      files: [bytes(1)],
    },
    { entryId: 'dddddddd', op: 'delete', status: 'pending', fields: null, files: [] },
    { entryId: 'eeeeeeee', op: 'update', status: 'conflict', fields: fields(), files: [] },
  ]
  const byId = Object.fromEntries((await knownEntries(business)).map((e) => [e.id, e]))
  assert.equal(byId.cccccccc.fields.amount, 20)
  assert.equal(byId.cccccccc.hasReceipt, true)
  assert.equal(byId.cccccccc.files.length, 1)
  assert.equal(byId.dddddddd.deleting, true)
  assert.equal(byId.dddddddd.fields.amount, 12.5)
  assert.equal(byId.eeeeeeee.conflict, true)
})

test('a check that breaks finds nothing rather than stopping the save', async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    outbox = null // listEntries is then iterated and throws
    assert.deepEqual(await checkForDuplicates(business, { type: 'expense', fields: fields() }), [])
  } finally {
    console.warn = warn
  }
})
