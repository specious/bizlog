import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_REPEAT_DATES, describeRepeat, repeatDates } from '../src/lib/trip-repeat.js'

const weekly = (from, to, weekdays, every = 1) =>
  repeatDates({ from, to, mode: 'weekly', weekdays, every })

test('every Tuesday in a range, both ends included', () => {
  // 2026-03-03 is a Tuesday.
  assert.deepEqual(weekly('2026-03-03', '2026-03-24', [2]).dates, [
    '2026-03-03',
    '2026-03-10',
    '2026-03-17',
    '2026-03-24',
  ])
  assert.deepEqual(weekly('2026-03-04', '2026-03-23', [2]).dates, ['2026-03-10', '2026-03-17'])
})

test('several days a week come out in date order', () => {
  assert.deepEqual(weekly('2026-03-02', '2026-03-08', [5, 1, 3]).dates, [
    '2026-03-02',
    '2026-03-04',
    '2026-03-06',
  ])
})

test('every other week counts from the week the range starts in', () => {
  assert.deepEqual(weekly('2026-03-02', '2026-04-06', [1], 2).dates, [
    '2026-03-02',
    '2026-03-16',
    '2026-03-30',
  ])
  // Starting mid-week: that week is the first, so its Monday-or-later days count.
  assert.deepEqual(weekly('2026-03-04', '2026-03-31', [3], 2).dates, ['2026-03-04', '2026-03-18'])
})

test('the 15th of each month, and a day a short month lacks gets the last day', () => {
  assert.deepEqual(
    repeatDates({ from: '2026-01-01', to: '2026-04-30', mode: 'monthly', day: 15 }).dates,
    ['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'],
  )
  assert.deepEqual(
    repeatDates({ from: '2026-01-01', to: '2026-04-30', mode: 'monthly', day: 31 }).dates,
    ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'],
  )
  assert.deepEqual(
    repeatDates({ from: '2024-02-01', to: '2024-02-29', mode: 'monthly', day: 30 }).dates,
    ['2024-02-29'],
  )
})

test('a monthly range is cut at both ends, and runs across a year', () => {
  assert.deepEqual(
    repeatDates({ from: '2026-01-20', to: '2026-02-10', mode: 'monthly', day: 15 }).dates,
    [],
  )
  assert.deepEqual(
    repeatDates({ from: '2025-11-01', to: '2026-02-28', mode: 'monthly', day: 1 }).dates,
    ['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01'],
  )
})

test('a daylight-saving change does not move a date', () => {
  // US clocks change on 2026-03-08 and 2026-11-01.
  const march = weekly('2026-03-01', '2026-03-31', [0]).dates
  assert.deepEqual(march, ['2026-03-01', '2026-03-08', '2026-03-15', '2026-03-22', '2026-03-29'])
})

test('a range or pattern that gives nothing says why', () => {
  assert.match(weekly('2026-03-10', '2026-03-01', [2]).problem, /before the first/)
  assert.match(weekly('', '2026-03-01', [2]).problem, /first and last/)
  assert.match(weekly('2026-02-30', '2026-03-01', [2]).problem, /first and last/)
  assert.match(weekly('2026-03-01', '2026-03-31', []).problem, /at least one day/)
  assert.match(weekly('2026-03-03', '2026-03-06', [1]).problem, /No date/)
  for (const r of [
    weekly('2026-03-10', '2026-03-01', [2]),
    weekly('2026-03-01', '2026-03-31', []),
  ]) {
    assert.deepEqual(r.dates, [])
  }
})

test('a range with too many dates is refused rather than cut short', () => {
  const r = weekly('2020-01-01', '2026-12-31', [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(r.dates, [])
  assert.match(r.problem, new RegExp(String(MAX_REPEAT_DATES)))
  // Right at the limit is fine.
  assert.equal(weekly('2026-01-01', '2026-12-31', [1]).dates.length, 52)
})

test('the pattern in words', () => {
  assert.equal(describeRepeat({ mode: 'weekly', weekdays: [2] }), 'Every Tuesday')
  assert.equal(describeRepeat({ mode: 'weekly', weekdays: [4, 2] }), 'Every Tuesday and Thursday')
  assert.equal(
    describeRepeat({ mode: 'weekly', weekdays: [1, 3, 5] }),
    'Every Monday, Wednesday and Friday',
  )
  assert.equal(describeRepeat({ mode: 'weekly', weekdays: [1], every: 2 }), 'Every other Monday')
  assert.equal(describeRepeat({ mode: 'monthly', day: 1 }), 'The 1st of each month')
  assert.equal(describeRepeat({ mode: 'monthly', day: 22 }), 'The 22nd of each month')
  assert.equal(describeRepeat({ mode: 'monthly', day: 13 }), 'The 13th of each month')
  assert.equal(describeRepeat({ mode: 'monthly', day: 23 }), 'The 23rd of each month')
})
