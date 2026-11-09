import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidenceFolderId } from '../src/lib/evidence.js'

const business = { name: 'Acme', receiptsFolderId: 'R', tripsFolderId: 'T' }

test('expense files go to Receipts and trip files to Trips', () => {
  assert.equal(evidenceFolderId(business, 'expense'), 'R')
  assert.equal(evidenceFolderId(business, 'mileage'), 'T')
})

test('a business with no Trips folder says so instead of handing Drive an undefined parent', () => {
  const old = { name: 'Acme', receiptsFolderId: 'R' }
  assert.equal(evidenceFolderId(old, 'expense'), 'R')
  assert.throws(() => evidenceFolderId(old, 'mileage'), /"Acme" has no Trips folder set/)
})
