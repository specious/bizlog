import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ENTRY_TYPE_IDS,
  entryType,
  folderOf,
  iconClassOf,
  iconOf,
  labelOf,
  nounOf,
  tabOf,
  takesFiles,
  titleOf,
} from '../src/lib/entry-types.js'
import { buildRow } from '../src/lib/entry-format.js'

test('every kind of entry says where it lives and what it is called', () => {
  assert.deepEqual(ENTRY_TYPE_IDS, ['expense', 'mileage', 'income'])
  for (const id of ENTRY_TYPE_IDS) {
    assert.ok(tabOf(id), `${id} has a tab`)
    assert.ok(nounOf(id) && labelOf(id) && iconOf(id), `${id} has a noun, a label and an icon`)
  }
  assert.equal(tabOf('expense'), 'Expenses')
  assert.equal(tabOf('mileage'), 'Mileage')
  assert.equal(tabOf('income'), 'Income')
  assert.equal(nounOf('mileage'), 'trip')
})

test('income takes no files; expenses and trips do, in their own folders', () => {
  assert.equal(takesFiles('income'), false)
  assert.equal(folderOf('income'), null)
  assert.equal(takesFiles('expense'), true)
  assert.equal(folderOf('expense'), 'Expenses')
  assert.equal(folderOf('mileage'), 'Trips')
})

test('an entry is titled by its vendor, its route, or its payer', () => {
  assert.equal(titleOf({ type: 'expense', fields: { vendor: 'Office Depot' } }), 'Office Depot')
  assert.equal(
    titleOf({ type: 'mileage', fields: { from: 'Home', to: 'Client' } }),
    'Home → Client',
  )
  assert.equal(
    titleOf({ type: 'mileage', fields: { from: 'Home', to: 'Client' } }, 'to'),
    'Home to Client',
  )
  assert.equal(titleOf({ type: 'income', fields: { payer: 'Acme Corp' } }), 'Acme Corp')
})

test('each kind has its own icon colour, with expenses as the default', () => {
  assert.equal(iconClassOf('expense'), '')
  assert.notEqual(iconClassOf('mileage'), iconClassOf('income'))
})

test('a type nobody registered is refused everywhere, never treated as a trip', () => {
  for (const f of [entryType, tabOf, nounOf, labelOf, iconOf, folderOf, takesFiles]) {
    assert.throws(() => f('mystery'), /Unknown entry type "mystery"/)
  }
  assert.throws(() => titleOf({ type: 'mystery', fields: {} }), /Unknown entry type/)
  assert.throws(() => buildRow('mystery', {}, null, 'id', 't'), /Unknown entry type/)
})
