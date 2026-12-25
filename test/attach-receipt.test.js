import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let outbox
let pending
let updated
let queued
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('outbox.js'), {
  exports: {
    listEntries: async () => outbox,
    updateQueuedEntry: async (id, change) => updated.push({ id, ...change }),
  },
})
mock.module(url('pending-edits.js'), {
  exports: {
    getPendingEdit: async () => pending,
    queueUpdate: async (change) => queued.push(change),
  },
})
const { attachReceipt, withBlanksFilled } = await import('../src/lib/attach-receipt.js')

const business = { id: 'biz' }
const file = new File([new Uint8Array([1])], 'r.jpg')
const fields = (over = {}) => ({
  date: '2026-03-05',
  vendor: 'Home Depot',
  amount: 84.17,
  category: '',
  description: 'lumber',
  ...over,
})
const entry = { id: 'aaaaaaaa', type: 'expense', loggedAt: 't0', fields: fields() }
const typed = { category: 'Supplies', description: 'something else', vendor: 'HD' }

beforeEach(() => {
  outbox = []
  pending = undefined
  updated = []
  queued = []
})

test('only what the entry has blank is filled in, and a reason for no receipt is over', () => {
  const filled = withBlanksFilled(fields({ noReceiptReason: 'Lost' }), {
    ...typed,
    mealType: 'With a business associate',
  })
  assert.equal(filled.category, 'Supplies')
  assert.equal(filled.description, 'lumber')
  assert.equal(filled.vendor, 'Home Depot')
  assert.equal(filled.noReceiptReason, '')
  assert.equal(filled.mealType, '', 'what doesn’t apply to the category is dropped')
})

test('an entry in the Sheet gets a change waiting to be sent, with the file', async () => {
  assert.equal(await attachReceipt(business, entry, [file], typed), 'queued')
  assert.equal(queued.length, 1)
  assert.deepEqual(queued[0].files, [file])
  assert.equal(queued[0].entry.loggedAt, 't0')
  assert.equal(queued[0].entry.id, 'aaaaaaaa')
  assert.equal(queued[0].fields.category, 'Supplies')
})

test('a change already waiting is built on, not undone', async () => {
  pending = { op: 'update', status: 'pending', fields: fields({ description: 'edited since' }) }
  await attachReceipt(business, entry, [file], typed)
  assert.equal(queued[0].fields.description, 'edited since')
})

test('an entry not sent yet takes the file beside what it has', async () => {
  const had = new File([new Uint8Array([2, 2])], 'old.jpg')
  outbox = [
    {
      id: 'aaaaaaaa-full',
      businessId: 'biz',
      status: 'pending',
      fields: fields(),
      files: [had],
    },
  ]
  assert.equal(await attachReceipt(business, entry, [file], typed), 'unsent')
  assert.deepEqual(updated[0].files, [had, file])
  assert.equal(queued.length, 0)
})

test('it says why when the receipt can’t be added now, and changes nothing', async () => {
  const unsent = { id: 'aaaaaaaa-full', businessId: 'biz', fields: fields(), files: [] }
  for (const [item, why] of [
    [{ ...unsent, status: 'syncing' }, /being sent/],
    [{ ...unsent, status: 'error', evidenceUrl: 'https://drive' }, /part-way/],
    [{ ...unsent, status: 'pending', files: Array(10).fill(file) }, /more than/],
  ]) {
    outbox = [item]
    await assert.rejects(attachReceipt(business, entry, [file], typed), why)
  }
  outbox = []
  for (const [change, why] of [
    [{ op: 'delete' }, /deletion/],
    [{ op: 'update', status: 'conflict' }, /decision/],
  ]) {
    pending = change
    await assert.rejects(attachReceipt(business, entry, [file], typed), why)
  }
  assert.equal(updated.length + queued.length, 0)
})
