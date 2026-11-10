import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resendCandidates, summarizeResend } from '../src/lib/resend.js'

const file = (name) => ({ name, size: 10 })
const rec = (id, createdAt, over = {}) => ({
  id,
  businessId: 'b1',
  type: 'expense',
  fields: { vendor: id },
  createdAt,
  ...over,
})

test('a backup brings its receipt files back with the row', () => {
  const c = resendCandidates([rec('a', '2026-01-01', { files: [file('r.jpg')] })], [])
  assert.equal(c[0].files.length, 1)
  assert.equal(c[0].receiptsLost, false)
  assert.equal(c[0].source, 'backup')
})

test('history alone can bring a row back but not its receipt, and says so', () => {
  const [c] = resendCandidates([], [rec('a', '2026-01-01', { attachments: [{ name: 'r.jpg' }] })])
  assert.equal(c.files.length, 0)
  assert.equal(c.receiptsLost, true)
})

test('an entry that never had a receipt lost nothing', () => {
  const [c] = resendCandidates([], [rec('a', '2026-01-01')])
  assert.equal(c.receiptsLost, false)
})

test('copies deleted to free space leave the row, flagged as lost', () => {
  const [c] = resendCandidates([rec('a', '2026-01-01', { files: [], hadFiles: true })], [])
  assert.equal(c.receiptsLost, true)
})

test('where both know an entry, the backup wins', () => {
  const [c] = resendCandidates(
    [rec('a', '2026-01-01', { files: [file('r.jpg')] })],
    [rec('a', '2026-01-01', { attachments: [{ name: 'r.jpg' }] })],
  )
  assert.equal(c.source, 'backup')
  assert.equal(c.receiptsLost, false)
})

test('they go back oldest first, and the counts add up', () => {
  const list = resendCandidates(
    [rec('new', '2026-03-01', { files: [file('r.jpg')] })],
    [rec('old', '2026-01-01', { attachments: [{ name: 'x' }] }), rec('mid', '2026-02-01')],
  )
  assert.deepEqual(
    list.map((c) => c.id),
    ['old', 'mid', 'new'],
  )
  assert.deepEqual(summarizeResend(list), { total: 3, restored: 1, lost: 1 })
})
