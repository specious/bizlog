import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkHeaders, SheetColumnsError } from '../src/lib/sheet-schema.js'

const EXPECTED = ['Date', 'Vendor', 'Amount', 'Notes', 'Entry ID', 'Edited At', 'No Receipt Reason']
const REQUIRED = 4

test('headers exactly as expected are fine', () => {
  assert.deepEqual(checkHeaders([...EXPECTED], EXPECTED, REQUIRED), { status: 'ok' })
})

test('case and stray spaces in a header do not matter', () => {
  const actual = EXPECTED.map((h) => ` ${h.toUpperCase()} `)
  assert.equal(checkHeaders(actual, EXPECTED, REQUIRED).status, 'ok')
})

test('columns the person added to the right are theirs and are left alone', () => {
  assert.equal(
    checkHeaders([...EXPECTED, 'Approved by', 'Project'], EXPECTED, REQUIRED).status,
    'ok',
  )
})

test("an older Bizlog's row gets the newer headers added", () => {
  const result = checkHeaders(EXPECTED.slice(0, 5), EXPECTED, REQUIRED)
  assert.deepEqual(result, { status: 'upgrade', from: 5, add: ['Edited At', 'No Receipt Reason'] })
})

test('a row that has only the core columns is still an upgrade', () => {
  const result = checkHeaders(EXPECTED.slice(0, REQUIRED), EXPECTED, REQUIRED)
  assert.equal(result.status, 'upgrade')
  assert.deepEqual(result.add, EXPECTED.slice(REQUIRED))
})

test('an upgrade never writes over a header the person put there', () => {
  const actual = [...EXPECTED.slice(0, 5), 'Reviewed']
  const result = checkHeaders(actual, EXPECTED, REQUIRED)
  assert.equal(result.status, 'mismatch')
  assert.equal(result.problems[0].found, 'Reviewed')
})

test('a moved column is a mismatch that names it', () => {
  const actual = ['Date', 'Amount', 'Vendor', 'Notes', 'Entry ID', 'Edited At', 'No Receipt Reason']
  const result = checkHeaders(actual, EXPECTED, REQUIRED)
  assert.equal(result.status, 'mismatch')
  assert.deepEqual(
    result.problems.map((p) => [p.column, p.expected, p.found]),
    [
      [1, 'Vendor', 'Amount'],
      [2, 'Amount', 'Vendor'],
    ],
  )
})

test('an inserted column shifts everything after it, and is a mismatch', () => {
  const actual = ['Date', 'Project', ...EXPECTED.slice(1)]
  assert.equal(checkHeaders(actual, EXPECTED, REQUIRED).status, 'mismatch')
})

test('an empty or too-short header row is not an older Bizlog, it is a mismatch', () => {
  assert.equal(checkHeaders([], EXPECTED, REQUIRED).status, 'mismatch')
  assert.equal(checkHeaders(['Date', 'Vendor'], EXPECTED, REQUIRED).status, 'mismatch')
})

test('the error says which column, what it holds, and what to do', () => {
  const { problems } = checkHeaders(
    ['Date', 'Amount', 'Vendor', 'Notes', 'Entry ID'],
    EXPECTED,
    REQUIRED,
  )
  const err = new SheetColumnsError('Expenses', problems)
  assert.match(err.message, /Expenses tab/)
  assert.match(err.message, /column B says "Amount" but should be "Vendor"/)
  assert.match(err.message, /and 3 more differ/)
  assert.match(err.message, /Put the header row back/)
})

test('columns past Z are named with letters like the Sheet does', () => {
  const expected = Array.from({ length: 28 }, (_, i) => `H${i}`)
  const actual = [...expected]
  actual[27] = 'x'
  const { problems } = checkHeaders(actual, expected, 28)
  assert.match(new SheetColumnsError('Tab', problems).message, /column AB/)
})
