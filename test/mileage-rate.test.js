import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mileageRateFor } from '../src/lib/mileage-rate.js'

test('the IRS rate changes on the exact effective dates, including the 2026 mid-year change', () => {
  assert.equal(mileageRateFor('2025-12-31'), 0.7)
  assert.equal(mileageRateFor('2026-01-01'), 0.725)
  assert.equal(mileageRateFor('2026-06-30'), 0.725)
  assert.equal(mileageRateFor('2026-07-01'), 0.76)
})

test('dates beyond the table keep the latest known rate; dates before it use the oldest', () => {
  assert.equal(mileageRateFor('2031-03-03'), 0.76)
  assert.equal(mileageRateFor('2019-05-05'), 0.7)
})
