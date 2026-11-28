import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSET_HEADERS,
  assetProblems,
  buildAssetRow,
  parseAssetRow,
  sameAssetFields,
} from '../src/lib/asset-records.js'

const fields = {
  description: 'Laptop, 14"',
  class: '5-year property',
  acquired: '2026-02-01',
  placed: '2026-02-10',
  cost: 1899.99,
  businessUse: 90,
  section179: 500,
  specialAllowance: 'Full',
  election: '',
  disposed: '',
  notes: '=SUM(1)',
}
const readBack = (row) =>
  row.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c))

test('an asset round-trips through a row, text and dates kept exactly as entered', () => {
  const row = buildAssetRow(fields, 'a1b2c3d4', 't')
  assert.equal(row.length, ASSET_HEADERS.length)
  assert.equal(row[ASSET_HEADERS.indexOf('Cost')], 1899.99, 'a number')
  assert.equal(
    row[ASSET_HEADERS.indexOf('Notes')],
    "'=SUM(1)",
    'text that looks like a formula is text',
  )
  const back = parseAssetRow(readBack(row), 4)
  assert.equal(back.id, 'a1b2c3d4')
  assert.deepEqual(back.fields, fields)
})

test('an empty business use or section 179 stays empty; zero is a figure', () => {
  const back = parseAssetRow(
    readBack(buildAssetRow({ ...fields, businessUse: '', section179: 0 }, 'a1b2c3d4', 't')),
    2,
  )
  assert.equal(back.fields.businessUse, '')
  assert.equal(back.fields.section179, 0)
})

test('two assets are the same when they say the same thing, however a number was typed', () => {
  assert.ok(sameAssetFields(fields, { ...fields, cost: '1899.99', businessUse: '90.0' }))
  assert.ok(!sameAssetFields(fields, { ...fields, cost: 1900 }))
  assert.ok(!sameAssetFields(fields, { ...fields, disposed: '2027-01-01' }))
  assert.ok(sameAssetFields({ ...fields, businessUse: '' }, { ...fields, businessUse: undefined }))
})

test('what cannot be saved is said in a sentence', () => {
  const today = '2026-11-17'
  assert.deepEqual(assetProblems(fields, today), [])
  assert.match(assetProblems({ ...fields, description: ' ' }, today)[0], /what it is/)
  assert.match(assetProblems({ ...fields, class: '' }, today)[0], /kind of property/)
  assert.match(assetProblems({ ...fields, cost: 0 }, today)[0], /cost/)
  assert.match(assetProblems({ ...fields, placed: '2027-01-01' }, today)[0], /future/)
  assert.match(
    assetProblems({ ...fields, placed: '2026-01-01', acquired: '2026-02-01' }, today)[0],
    /before it was acquired/,
  )
  assert.match(assetProblems({ ...fields, businessUse: 0 }, today)[0], /1 to 100/)
  assert.match(assetProblems({ ...fields, businessUse: 101 }, today)[0], /1 to 100/)
  assert.match(assetProblems({ ...fields, section179: 5000 }, today)[0], /more than the cost/)
  assert.match(
    assetProblems({ ...fields, disposed: '2026-01-01' }, today)[0],
    /before it was placed/,
  )
})

test('start-up costs ask for the date the business began, not a date placed in service', () => {
  const startup = { ...fields, class: 'Start-up costs', placed: '2027-01-01' }
  assert.match(assetProblems(startup, '2026-11-17')[0], /business began/)
})
