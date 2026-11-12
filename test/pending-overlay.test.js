import { test } from 'node:test'
import assert from 'node:assert/strict'
import { overlayPending, overlayPendingOnOutbox, pendingLabel } from '../src/lib/pending-overlay.js'

const entry = (id, over = {}) => ({ type: 'expense', id, fields: { vendor: 'Old' }, ...over })
const edit = (entryId, over = {}) => ({
  type: 'expense',
  entryId,
  op: 'update',
  fields: { vendor: 'New' },
  files: [],
  status: 'pending',
  ...over,
})

test('an entry with a waiting edit is shown as it will be, with the change attached', () => {
  const [a, b] = overlayPending([entry('aaaaaaaa'), entry('bbbbbbbb')], [edit('aaaaaaaa')])
  assert.equal(a.fields.vendor, 'New')
  assert.equal(a.pending.op, 'update')
  assert.equal(b.fields.vendor, 'Old')
  assert.equal(b.pending, undefined)
})

test('with nothing waiting the very same list comes back', () => {
  const list = [entry('aaaaaaaa')]
  assert.equal(overlayPending(list, []), list)
})

test('a waiting delete leaves the entry as it was, marked', () => {
  const [a] = overlayPending(
    [entry('aaaaaaaa')],
    [edit('aaaaaaaa', { op: 'delete', fields: null })],
  )
  assert.equal(a.fields.vendor, 'Old')
  assert.equal(a.pending.op, 'delete')
})

test('a file waiting to be added counts as a receipt the entry is about to have', () => {
  const [a] = overlayPending([entry('aaaaaaaa')], [edit('aaaaaaaa', { files: ['f'] })])
  assert.equal(a.hasEvidence, true)
})

test('a trip is never matched to an expense with the same ID, and outbox entries match by short ID', () => {
  const [t] = overlayPending([entry('aaaaaaaa', { type: 'mileage' })], [edit('aaaaaaaa')])
  assert.equal(t.pending, undefined)
  const [o] = overlayPendingOnOutbox([entry('aaaaaaaa-1111-2222')], [edit('aaaaaaaa')])
  assert.equal(o.fields.vendor, 'New')
})

test('badges say what is waiting, and what needs the person', () => {
  assert.equal(pendingLabel(edit('x')), 'Edit waiting')
  assert.equal(pendingLabel(edit('x', { op: 'delete' })), 'Delete waiting')
  assert.equal(pendingLabel(edit('x', { status: 'error' })), 'Couldn’t send')
  assert.equal(pendingLabel(edit('x', { status: 'conflict', conflict: {} })), 'Needs your decision')
  assert.equal(
    pendingLabel(edit('x', { status: 'conflict', conflict: { gone: true } })),
    'Deleted in Sheet',
  )
})

import { fieldChanges } from '../src/lib/pending-overlay.js'

test('what a change would do is listed field by field, in the person’s words', () => {
  const before = { date: '2026-09-18', vendor: 'Staples', amount: 12.5, notes: '' }
  const after = { date: '2026-09-18', vendor: 'Depot', amount: '12.50', notes: 'rush' }
  assert.deepEqual(fieldChanges('expense', before, after), [
    { label: 'Vendor', from: 'Staples', to: 'Depot' },
    { label: 'Notes', from: '(none)', to: 'rush' },
  ])
  assert.deepEqual(
    fieldChanges('mileage', { miles: 12.4, rate: 0.7 }, { miles: '13', rate: 0.7 }),
    [{ label: 'Miles', from: '12.4', to: '13' }],
  )
  assert.deepEqual(fieldChanges('expense', before, before), [])
})

import { offlineEntryOf } from '../src/lib/pending-overlay.js'

test('an entry known only from this device can be changed offline, found later by its ID', () => {
  const entry = offlineEntryOf({
    id: 'aaaaaaaa-1111-2222',
    type: 'mileage',
    createdAt: 't0',
    fields: { from: 'a' },
    evidenceUrl: null,
    attachments: [{ name: 'x.jpg' }],
  })
  assert.deepEqual(
    [entry.id, entry.tab, entry.rowNumber, entry.loggedAt, entry.hasEvidence, entry.offline],
    ['aaaaaaaa', 'Mileage', null, 't0', true, true],
  )
})

test('a file added to an entry with none makes one attachment, two make several', () => {
  const [one] = overlayPending([entry('aaaaaaaa')], [edit('aaaaaaaa', { files: ['f'] })])
  assert.equal(one.attachmentKind, 'file')
  const [two] = overlayPending([entry('aaaaaaaa')], [edit('aaaaaaaa', { files: ['f', 'g'] })])
  assert.equal(two.attachmentKind, 'folder')
})

test('a file added to one that already has a file makes several', () => {
  const had = entry('aaaaaaaa', { hasEvidence: true, attachmentKind: 'file' })
  const [a] = overlayPending([had], [edit('aaaaaaaa', { files: ['f'] })])
  assert.equal(a.attachmentKind, 'folder')
})

test('no count is claimed for a file whose kind was never read', () => {
  const had = entry('aaaaaaaa', { hasEvidence: true })
  const [a] = overlayPending([had], [edit('aaaaaaaa', { files: ['f'] })])
  assert.equal(a.hasEvidence, true)
  assert.equal(a.attachmentKind, undefined)
})

test('an edit that adds no files leaves the attachments as they were', () => {
  const had = entry('aaaaaaaa', { hasEvidence: true, attachmentKind: 'file' })
  const [a] = overlayPending([had], [edit('aaaaaaaa')])
  assert.equal(a.attachmentKind, 'file')
})
