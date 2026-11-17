import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupByMonth, monthKey, monthLabel } from '../src/lib/group.js'

const expense = (date, amount) => ({ type: 'expense', fields: { date, amount } })
const trip = (date, miles, rate) => ({ type: 'mileage', fields: { date, miles, rate } })

test('draws month boundaries over an already date-sorted list', () => {
  const groups = groupByMonth([
    expense('2026-11-04', 10),
    expense('2026-11-01', 5),
    expense('2026-10-22', 7),
  ])
  assert.deepEqual(
    groups.map((g) => [g.key, g.entries.length]),
    [
      ['2026-11', 2],
      ['2026-10', 1],
    ],
  )
  assert.deepEqual(
    groups.map((g) => g.label),
    ['November 2026', 'October 2026'],
  )
})

test('totalAmount combines expense dollars with mileage deductions; totalMiles stays separate', () => {
  const [group] = groupByMonth([expense('2026-11-04', 42.5), trip('2026-11-05', 12.4, 0.76)])
  assert.equal(group.totalAmount, 51.92) // 42.50 + (12.4 * 0.76 = 9.424, a trip rounded to 9.42)
  assert.equal(group.totalMiles, 12.4)
})

test('tolerates missing or non-numeric values instead of producing NaN totals', () => {
  const [group] = groupByMonth([expense('2026-11-04', undefined), trip('2026-11-05', 'x', '0.76')])
  assert.equal(group.totalAmount, 0)
  assert.equal(group.totalMiles, 0)
})

test('undated entries get their own group', () => {
  assert.equal(monthKey(''), 'unknown')
  assert.equal(monthKey(undefined), 'unknown')
  assert.equal(monthLabel('unknown'), 'Undated')
})

test('an empty list produces no groups', () => {
  assert.deepEqual(groupByMonth([]), [])
})

test('entries named as uncounted are listed but left out of the totals', () => {
  const doomed = { ...expense('2026-11-04', 100), doomed: true }
  const [group] = groupByMonth(
    [doomed, expense('2026-11-03', 5), trip('2026-11-02', 10, 0.5)],
    (e) => e.doomed,
  )
  assert.equal(group.entries.length, 3)
  assert.equal(group.totalAmount, 10)
  assert.equal(group.totalMiles, 10)
})

test('a month adds up in whole cents, each trip rounded as the Sheet and the summary round it', () => {
  // Float sums drift: ten dimes is not exactly a dollar, and these trips'
  // unrounded products (7.035 each) would total 14.07 where two rounded ones
  // are 7.04 + 7.04.
  const dimes = Array.from({ length: 10 }, () => expense('2026-11-04', 0.1))
  assert.equal(groupByMonth(dimes)[0].totalAmount, 1)
  const [group] = groupByMonth([trip('2026-11-04', 10.5, 0.67), trip('2026-11-05', 10.5, 0.67)])
  assert.equal(group.totalAmount, 14.08)
})

test('the month label follows the locale', async () => {
  const { setLocale } = await import('../src/lib/locale.js')
  setLocale('de-DE')
  try {
    assert.equal(monthLabel('2026-11'), 'November 2026')
    assert.equal(monthLabel('2026-03'), 'März 2026')
  } finally {
    setLocale('en-US')
  }
})

const income = (date, amount, kind = 'Client or customer payment') => ({
  type: 'income',
  fields: { date, amount, kind },
})

test('income is totalled apart from spending, and a refund given is taken off it', () => {
  const [group] = groupByMonth([
    expense('2026-11-04', 40),
    income('2026-11-05', 500),
    income('2026-11-06', 25, 'Other business income'),
    income('2026-11-07', 100, 'Refund or return given'),
  ])
  assert.equal(group.totalAmount, 40, 'income is not spending')
  assert.equal(group.incomeAmount, 425) // 500 + 25 - 100
  assert.equal(group.totalMiles, 0)
})

test('income marked for deletion is left out, like any other entry', () => {
  const [group] = groupByMonth([income('2026-11-05', 500)], () => true)
  assert.equal(group.incomeAmount, 0)
})

test('an entry of a type nobody registered is refused, not counted as a trip', () => {
  assert.throws(
    () => groupByMonth([{ type: 'mystery', fields: { date: '2026-11-05' } }]),
    /Unknown entry type/,
  )
})
