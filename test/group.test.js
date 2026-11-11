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
  assert.ok(Math.abs(group.totalAmount - (42.5 + 12.4 * 0.76)) < 1e-9)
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
