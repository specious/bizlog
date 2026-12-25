import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  historyFill,
  historyLookup,
  historyNote,
  knownNames,
  suggestFromHistory,
} from '../src/lib/vendor-history.js'

const expense = (id, date, vendor, amount, extra = {}) => ({
  id,
  type: 'expense',
  loggedAt: `${date}T12:00:00.000Z`,
  fields: { date, vendor, amount, ...extra },
})

test('a vendor is logged the way it was last time, from the newest entry', () => {
  const known = [
    expense('1', '2026-01-10', 'Home Depot', 10, {
      category: 'Supplies',
      paymentMethod: 'Card',
      description: 'old job',
    }),
    expense('2', '2026-02-10', 'The Home Depot #12', 20, {
      category: 'Repairs & maintenance',
      paymentMethod: 'Cash',
      description: 'fence repair',
    }),
    expense('3', '2026-02-11', 'Staples', 5, { category: 'Office expense' }),
  ]
  const s = suggestFromHistory('HOME DEPOT', 'expense', known)
  assert.equal(s.entry.id, '2')
  assert.equal(s.category, 'Repairs & maintenance')
  assert.equal(s.paymentMethod, 'Cash')
  assert.equal(s.description, 'fence repair')
})

test('a vendor never seen before has no history, and empty fields are not suggested', () => {
  const known = [expense('1', '2026-01-10', 'Staples', 5, { category: '', description: '' })]
  assert.equal(suggestFromHistory('Home Depot', 'expense', known), null)
  assert.equal(suggestFromHistory('Staples', 'expense', known), null)
  const withCategory = [
    expense('1', '2026-01-10', 'Staples', 5, { category: 'Office expense', description: '' }),
  ]
  assert.deepEqual(Object.keys(suggestFromHistory('Staples', 'expense', withCategory)).sort(), [
    'category',
    'entry',
  ])
})

test('income is remembered by its payer, as its kind and how it was received', () => {
  const known = [
    {
      id: 'i',
      type: 'income',
      loggedAt: '2026-01-01T00:00:00Z',
      fields: {
        date: '2026-01-01',
        payer: 'Acme',
        amount: 5,
        kind: 'Client payment',
        receivedVia: 'Bank transfer',
      },
    },
    expense('1', '2026-01-10', 'Acme', 5, { category: 'Supplies' }),
  ]
  const s = suggestFromHistory('ACME', 'income', known)
  assert.equal(s.kind, 'Client payment')
  assert.equal(s.receivedVia, 'Bank transfer')
  assert.equal(s.category, undefined)
})

// --- filled into a form -----------------------------------------------------------------

const past = [
  expense('1', '2026-01-05', 'Home Depot', 10, {
    category: 'Supplies',
    paymentMethod: 'Cash',
    description: 'lumber',
  }),
  expense('2', '2026-02-05', 'Staples', 10, { category: 'No such category' }),
  expense('3', '2026-03-05', 'HOME DEPOT #4412', 10, { category: 'Repairs & maintenance' }),
]

test('history fills a form in the form’s own terms, from the latest entry', () => {
  assert.deepEqual(historyFill('Home Depot', 'expense', past.slice(0, 1)), {
    name: 'Home Depot',
    values: { category: 'Supplies', paymentMethod: 'cash', description: 'lumber' },
  })
  assert.deepEqual(historyFill('Home Depot', 'expense', past).values, {
    category: 'Repairs & maintenance',
  })
  assert.equal(historyFill('Staples', 'expense', past), null, 'nothing usable to fill')
  assert.equal(historyFill('', 'expense', past), null)
})

test('while typing, only the same name fills, whatever its case or store number', () => {
  const lookUp = historyLookup('expense', past)
  assert.equal(lookUp('Home'), null)
  assert.equal(lookUp('Home Depo'), null)
  assert.equal(lookUp(''), null)
  assert.equal(lookUp('home depot').values.category, 'Repairs & maintenance')
})

test('an entry marked for deletion teaches nothing', () => {
  const going = [{ ...past[0], deleting: true }]
  assert.equal(historyFill('Home Depot', 'expense', going), null)
  assert.equal(historyLookup('expense', going)('Home Depot'), null)
  assert.deepEqual(knownNames('expense', going), [])
})

test('income is filled with its kind and how it arrived', () => {
  const paid = {
    type: 'income',
    loggedAt: 't',
    fields: { payer: 'Acme', kind: 'nonsense', receivedVia: 'Check' },
  }
  assert.deepEqual(historyFill('Acme', 'income', [paid]).values, { receivedVia: 'Check' })
  assert.equal(
    historyNote({ name: 'Acme', values: { receivedVia: 'Check' } }),
    'Filled in from your earlier entry for Acme: how it was received. Change anything that’s different this time.',
  )
})

test('the names to suggest are each once, the latest first', () => {
  assert.deepEqual(knownNames('expense', past), ['HOME DEPOT #4412', 'Staples'])
  assert.deepEqual(knownNames('income', past), [])
})
