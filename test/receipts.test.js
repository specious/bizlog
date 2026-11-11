import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasReceipt, missingReceipt, receiptRule } from '../src/lib/receipts.js'

const expense = (fields, rest = {}) => ({
  type: 'expense',
  fields: { vendor: 'Office Depot', amount: 10, description: '', notes: '', ...fields },
  ...rest,
})

test('a receipt is required from $75 up, to the cent, and not below', () => {
  assert.equal(receiptRule({ amount: 74.99 }), null)
  assert.equal(receiptRule({ amount: 74.995 }), 'amount', 'rounds to whole cents first: $75.00')
  assert.equal(receiptRule({ amount: '75' }), 'amount')
  assert.equal(receiptRule({ amount: 1200 }), 'amount')
  assert.equal(receiptRule({ amount: 0 }), null)
})

test('lodging needs a receipt at any amount, recognised by what the expense says it is', () => {
  assert.equal(receiptRule({ vendor: 'Hampton Inn', amount: 9 }), 'lodging')
  assert.equal(receiptRule({ vendor: 'Airbnb', amount: 20 }), 'lodging')
  assert.equal(
    receiptRule({ vendor: 'Marriott', description: 'hotel for the conference', amount: 20 }),
    'lodging',
  )
  assert.equal(receiptRule({ vendor: 'Dinner', notes: 'bed & breakfast', amount: 20 }), 'lodging')
  // A word that merely contains one doesn't count.
  assert.equal(receiptRule({ vendor: 'Spinning Wheel', description: 'binding', amount: 20 }), null)
})

test('what counts as having a receipt, in the shapes an entry takes', () => {
  assert.ok(hasReceipt({ hasEvidence: true }), 'a row read from the Sheet with a link')
  assert.ok(hasReceipt({ evidenceUrl: 'https://drive.example/x' }))
  assert.ok(hasReceipt({ files: [{}] }), 'files still waiting to upload')
  assert.ok(hasReceipt({ uploadProgress: { url: 'u' } }))
  assert.ok(!hasReceipt({}))
  assert.ok(!hasReceipt({ evidenceUrl: 'u', receiptsLost: true }), 'a link to files that are gone')
})

test('only an expense over the line with nothing attached is missing a receipt', () => {
  assert.equal(missingReceipt(expense({ amount: 80 })), 'amount')
  assert.equal(missingReceipt(expense({ amount: 80 }, { hasEvidence: true })), null)
  assert.equal(missingReceipt(expense({ amount: 20 })), null)
  assert.equal(missingReceipt(expense({ vendor: 'Super 8 Motel', amount: 20 })), 'lodging')
  // Trips don't need receipts.
  assert.equal(missingReceipt({ type: 'mileage', fields: { miles: 500, rate: 0.7 } }), null)
})
