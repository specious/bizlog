import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dollars, sheetAmount, toCents, tripCents } from '../src/lib/money.js'

test('dollars become whole cents, however they arrive', () => {
  assert.equal(toCents(12.5), 1250)
  assert.equal(toCents('12.50'), 1250)
  assert.equal(toCents('0.1') + toCents('0.2'), 30)
  assert.equal(toCents(''), 0)
  assert.equal(toCents(undefined), 0)
  assert.equal(toCents('abc'), 0)
})

test('float noise does not decide which way a half-cent goes', () => {
  // 1.005 is stored as 1.00499999999999989...; to a person it is a half cent, and halves go up.
  assert.equal(toCents(1.005), 101)
  assert.equal(toCents(74.995), 7500)
  assert.equal(toCents(2.675), 268)
  assert.equal(toCents(1.4), 140)
})

test('a trip is rounded to the cent once, as a whole, the same way every time', () => {
  assert.equal(tripCents({ miles: 12.4, rate: 0.76 }), 942) // 9.424
  assert.equal(tripCents({ miles: '10.5', rate: '0.67' }), 704) // 7.035: a half cent, up
  assert.equal(tripCents({ miles: 1, rate: 0.725 }), 73) // 72.5 cents
  assert.equal(tripCents({ miles: 100, rate: 0.7 }), 7000)
  assert.equal(tripCents({ miles: '', rate: 0.7 }), 0)
  assert.equal(tripCents({ miles: 10, rate: undefined }), 0)
})

test('the same trip is the same number wherever it is added up', () => {
  // Ten identical trips: summing rounded cents is what the Sheet's column does.
  const fields = { miles: 10.5, rate: 0.67 }
  const total = Array.from({ length: 10 }, () => tripCents(fields)).reduce((a, b) => a + b, 0)
  assert.equal(total, 7040)
})

test('what goes to the Sheet is a number', () => {
  assert.equal(sheetAmount(1250), 12.5)
  assert.equal(typeof sheetAmount(1250), 'number')
  assert.equal(dollars(942), 9.42)
})
