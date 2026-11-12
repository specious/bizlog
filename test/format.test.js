import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatEntryDetail } from '../src/lib/format.js'

test('an expense’s detail line is its date, category and payment method', () => {
  const item = {
    type: 'expense',
    fields: { date: '2026-09-18', category: 'Supplies', paymentMethod: 'Visa 4242' },
  }
  assert.equal(formatEntryDetail(item, 'en-US'), 'Sep 18 · Supplies · Visa 4242')
})

test('an expense leaves out what it doesn’t have', () => {
  const item = { type: 'expense', fields: { date: '2026-09-18', category: 'Supplies' } }
  assert.equal(formatEntryDetail(item, 'en-US'), 'Sep 18 · Supplies')
})

test('a trip’s detail line is its date and purpose', () => {
  const item = { type: 'mileage', fields: { date: '2026-09-18', purpose: 'Client visit' } }
  assert.equal(formatEntryDetail(item, 'en-US'), 'Sep 18 · Client visit')
})

test('a trip with no purpose is just its date', () => {
  const item = { type: 'mileage', fields: { date: '2026-09-18', purpose: '' } }
  assert.equal(formatEntryDetail(item, 'en-US'), 'Sep 18')
})
