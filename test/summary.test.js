import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemize, summarize, yearsWithEntries } from '../src/lib/summary.js'
import { tripCents } from '../src/lib/money.js'

const expense = (date, category, amount, extra = {}) => ({
  type: 'expense',
  loggedAt: `${date}T10:00:00Z`,
  fields: { date, vendor: 'V', category, amount, description: '', notes: '' },
  ...extra,
})
const trip = (date, miles, rate) => ({
  type: 'mileage',
  loggedAt: `${date}T10:00:00Z`,
  fields: { date, from: 'a', to: 'b', miles, rate },
})

test('the years with entries, newest first', () => {
  const entries = [expense('2025-03-01', 'Supplies', 1), expense('2026-03-01', 'Supplies', 1)]
  assert.deepEqual(yearsWithEntries(entries), [2026, 2025])
  assert.deepEqual(yearsWithEntries([]), [])
})

test('money is added in whole cents, so 0.1 + 0.2 is 0.30 and totals match the Sheet', () => {
  const s = summarize(
    [expense('2026-01-01', 'Supplies', 0.1), expense('2026-01-02', 'Supplies', 0.2)],
    2026,
  )
  assert.equal(s.expenseCents, 30)
  assert.equal(s.byCategory[0].cents, 30)
})

test('only the chosen year is counted, split by category and by month', () => {
  const s = summarize(
    [
      expense('2026-01-10', 'Supplies', 10),
      expense('2026-01-20', 'Travel', 100),
      expense('2026-03-05', 'Supplies', 5.5),
      expense('2025-12-31', 'Supplies', 999),
      expense('2027-01-01', 'Supplies', 999),
    ],
    2026,
  )
  assert.equal(s.expenseCents, 11550)
  assert.equal(s.expenseCount, 3)
  const supplies = s.byCategory.find((c) => c.category === 'Supplies')
  assert.deepEqual([supplies.cents, supplies.count, supplies.line], [1550, 2, '22'])
  assert.equal(s.byMonth[0].expenseCents, 11000)
  assert.equal(s.byMonth[1].expenseCents, 0)
  assert.equal(s.byMonth[2].expenseCents, 550)
  assert.equal(s.byMonth.length, 12)
})

test('categories come in Schedule C order, with unknown ones last and without a line', () => {
  const s = summarize(
    [
      expense('2026-01-01', 'Travel', 1),
      expense('2026-01-01', 'Old renamed category', 500),
      expense('2026-01-01', 'Supplies', 2),
      expense('2026-01-01', '', 3),
    ],
    2026,
  )
  assert.deepEqual(
    s.byCategory.map((c) => c.category),
    ['Supplies', 'Travel', 'Old renamed category', 'Uncategorized'],
  )
  assert.equal(s.byCategory.find((c) => c.category === 'Old renamed category').line, null)
})

test('meals are deductible at half, and the summary says so', () => {
  const s = summarize(
    [expense('2026-01-01', 'Meals (50%)', 101), expense('2026-01-01', 'Supplies', 10)],
    2026,
  )
  const meals = s.byCategory.find((c) => c.category === 'Meals (50%)')
  assert.equal(meals.cents, 10100)
  assert.equal(meals.deductibleCents, 5050)
  assert.equal(s.deductibleExpenseCents, 5050 + 1000)
  assert.equal(s.expenseCents, 11100, 'what was spent is still the whole amount')
})

test('a trip is rounded to the cent by itself, as the Sheet does, and mileage is kept apart from expenses', () => {
  assert.equal(tripCents({ miles: 12.4, rate: 0.76 }), 942) // 9.424
  const s = summarize(
    [
      trip('2026-05-01', 12.4, 0.76),
      trip('2026-05-02', 12.4, 0.76),
      expense('2026-05-01', 'Supplies', 1),
    ],
    2026,
  )
  assert.deepEqual(s.mileage, { trips: 2, miles: 24.8, cents: 1884 })
  assert.equal(s.expenseCents, 100)
  assert.equal(s.byMonth[4].mileageCents, 1884)
})

test('gas on top of the standard mileage rate is called out; either alone is not', () => {
  const gas = expense('2026-02-01', 'Vehicle & gas', 40)
  assert.deepEqual(summarize([gas, trip('2026-02-02', 10, 0.7)], 2026).vehicleOverlap, {
    cents: 4000,
    count: 1,
  })
  assert.equal(summarize([gas], 2026).vehicleOverlap, null)
  assert.equal(summarize([trip('2026-02-02', 10, 0.7)], 2026).vehicleOverlap, null)
})

test('expenses that need a receipt and have none are counted', () => {
  const s = summarize(
    [
      expense('2026-01-01', 'Supplies', 80),
      expense('2026-01-01', 'Supplies', 90, { hasEvidence: true }),
      expense('2026-01-01', 'Supplies', 20),
    ],
    2026,
  )
  assert.deepEqual(s.missingReceipts, { count: 1, cents: 8000 })
})

test('an entry with an unreadable date is left out of the months rather than breaking the report', () => {
  const s = summarize(
    [expense('2026-xx-01', 'Supplies', 5), expense('2026-02-01', 'Supplies', 7)],
    2026,
  )
  assert.equal(s.byMonth[1].expenseCents, 700)
})

test('the itemised list is oldest first, ties by when they were logged', () => {
  const a = expense('2026-02-01', 'Supplies', 1)
  const b = { ...expense('2026-01-15', 'Supplies', 1), loggedAt: '2026-01-15T09:00:00Z' }
  const c = { ...expense('2026-02-01', 'Supplies', 1), loggedAt: '2026-02-01T08:00:00Z' }
  assert.deepEqual(itemize([a, b, c, expense('2025-01-01', 'Supplies', 1)], 2026), [b, c, a])
})

test('expenses set aside with a reason are counted apart from the ones still missing a receipt', () => {
  const withReason = {
    ...expense('2026-03-03', 'Supplies', 150),
    fields: {
      ...expense('2026-03-03', 'Supplies', 150).fields,
      noReceiptReason: 'Lost, or never given one',
    },
  }
  const s = summarize([expense('2026-03-01', 'Supplies', 100), withReason], 2026)
  assert.deepEqual(s.missingReceipts, { count: 1, cents: 10000 })
  assert.deepEqual(s.excusedReceipts, { count: 1, cents: 15000 })
  assert.equal(s.expenseCents, 25000, 'both are still expenses')
})
