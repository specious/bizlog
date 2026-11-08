import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeNumeric } from '../src/lib/numeric.js'

test('keeps digits and a single decimal point', () => {
  assert.equal(sanitizeNumeric('42'), '42')
  assert.equal(sanitizeNumeric('42.50'), '42.50')
  assert.equal(sanitizeNumeric('.5'), '.5')
  assert.equal(sanitizeNumeric('5.'), '5.')
})

test('strips currency symbols, grouping commas, letters and spaces', () => {
  assert.equal(sanitizeNumeric('$1,234.50'), '1234.50')
  assert.equal(sanitizeNumeric(' 12 mi'), '12')
  assert.equal(sanitizeNumeric('abc'), '')
  assert.equal(sanitizeNumeric('-5'), '5', 'no negative amounts')
  assert.equal(sanitizeNumeric('1e5'), '15', 'no exponent notation')
})

test('only the first decimal point survives, without discarding the digits after it', () => {
  assert.equal(sanitizeNumeric('5.2.3'), '5.23')
  assert.equal(sanitizeNumeric('..'), '.')
  assert.equal(sanitizeNumeric('1.2.3.4'), '1.234')
})

test('is idempotent, which the caret-restoring input handler relies on', () => {
  for (const input of ['$1,234.5.6', 'x', '', '0.000', '9.9.9']) {
    const once = sanitizeNumeric(input)
    assert.equal(sanitizeNumeric(once), once)
  }
})
