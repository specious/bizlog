import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LATE_AFTER_DAYS,
  addedLabel,
  addedLater,
  daysAfter,
  describeGap,
  gapNote,
  gapOf,
  lateByToday,
  lateCount,
  lateSentence,
  loggedAtOf,
  localDateOf,
} from '../src/lib/lateness.js'

// An instant on a given local day and time, so these hold in any time zone.
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const entry = (date, loggedAt) => ({ fields: { date }, loggedAt })

test('an instant is placed on the calendar day where the person is', () => {
  assert.equal(localDateOf(at(2026, 11, 28, 0, 5)), '2026-11-28')
  assert.equal(localDateOf(at(2026, 11, 28, 23, 55)), '2026-11-28')
  assert.equal(localDateOf(''), null)
  assert.equal(localDateOf('not a time'), null)
})

test('the gap is whole calendar days from the entry’s date to the day it was logged', () => {
  assert.equal(daysAfter('2026-11-28', at(2026, 11, 28, 9)), 0)
  assert.equal(daysAfter('2026-11-27', at(2026, 11, 28, 0, 5)), 1)
  assert.equal(daysAfter('2026-11-20', at(2026, 11, 28, 23, 55)), 8)
  assert.equal(daysAfter('2026-03-04', at(2026, 11, 28)), 269)
})

test('the gap counts calendar days across a month, a year and a leap day', () => {
  assert.equal(daysAfter('2026-01-31', at(2026, 2, 1)), 1)
  assert.equal(daysAfter('2025-12-31', at(2026, 1, 1)), 1)
  assert.equal(daysAfter('2024-02-28', at(2024, 3, 1)), 2)
  assert.equal(daysAfter('2025-02-28', at(2025, 3, 1)), 1)
})

test('an entry dated after it was logged has a negative gap, and is never "late"', () => {
  assert.equal(daysAfter('2026-12-05', at(2026, 11, 28)), -7)
  assert.equal(addedLater(entry('2026-12-05', at(2026, 11, 28))), false)
  assert.equal(gapNote(entry('2026-12-05', at(2026, 11, 28))), null)
})

test('a date or a stamp that can’t be read gives no gap, rather than a guess', () => {
  assert.equal(daysAfter('', at(2026, 11, 28)), null)
  assert.equal(daysAfter('11/28/2026', at(2026, 11, 28)), null)
  assert.equal(daysAfter('2026-11-28', ''), null)
  assert.equal(daysAfter(undefined, undefined), null)
  assert.equal(gapOf({}), null)
  assert.equal(addedLater({}), false)
  assert.equal(addedLabel({}), null)
})

test('a Ledger entry and one still in the outbox both say when they were logged', () => {
  const stamp = at(2026, 11, 28)
  assert.equal(loggedAtOf({ loggedAt: stamp }), stamp)
  assert.equal(loggedAtOf({ createdAt: stamp }), stamp)
  assert.equal(loggedAtOf({ loggedAt: stamp, createdAt: 'x' }), stamp)
  assert.equal(loggedAtOf({}), '')
  assert.equal(gapOf({ fields: { date: '2026-11-01' }, createdAt: stamp }), 27)
})

test('an entry is called added later only past a week', () => {
  assert.equal(LATE_AFTER_DAYS, 7)
  assert.equal(addedLater(entry('2026-11-21', at(2026, 11, 28))), false) // exactly 7 days
  assert.equal(addedLater(entry('2026-11-20', at(2026, 11, 28))), true) // 8 days
  assert.equal(addedLater(entry('2026-11-28', at(2026, 11, 28))), false)
})

test('the words for a gap get coarser as it grows', () => {
  assert.equal(describeGap(1), '1 day')
  assert.equal(describeGap(5), '5 days')
  assert.equal(describeGap(13), '13 days')
  assert.equal(describeGap(14), '2 weeks')
  assert.equal(describeGap(21), '3 weeks')
  assert.equal(describeGap(59), '8 weeks')
  assert.equal(describeGap(60), '2 months')
  assert.equal(describeGap(269), '9 months')
  assert.equal(describeGap(547), '18 months')
  assert.equal(describeGap(548), '2 years')
  assert.equal(describeGap(1200), '3 years')
  assert.equal(describeGap(0), '')
  assert.equal(describeGap(-3), '')
  assert.equal(describeGap(null), '')
  assert.equal(describeGap(NaN), '')
})

test('a list row labels only what was added later; the entry’s page says it from day one', () => {
  const late = entry('2026-03-04', at(2026, 11, 28))
  assert.equal(addedLabel(late), 'Added 9 months later')
  assert.equal(gapNote(late), '9 months after its date')

  const nextDay = entry('2026-11-27', at(2026, 11, 28))
  assert.equal(addedLabel(nextDay), null)
  assert.equal(gapNote(nextDay), '1 day after its date')

  const sameDay = entry('2026-11-28', at(2026, 11, 28))
  assert.equal(addedLabel(sameDay), null)
  assert.equal(gapNote(sameDay), null)
})

test('the year’s count is the entries added later, out of all of them', () => {
  const entries = [
    entry('2026-11-28', at(2026, 11, 28)),
    entry('2026-11-20', at(2026, 11, 28)),
    entry('2026-01-02', at(2026, 11, 28)),
    {},
  ]
  assert.deepEqual(lateCount(entries), { count: 2, of: 4 })
  assert.deepEqual(lateCount([]), { count: 0, of: 0 })
})

test('a form warns about a date only once it is far enough back that saving it is late', () => {
  const now = new Date(2026, 10, 28, 12)
  assert.equal(lateByToday('2026-11-28', now), null)
  assert.equal(lateByToday('2026-11-21', now), null) // 7 days: still at or near the time
  assert.equal(lateByToday('2026-11-20', now), 8)
  assert.equal(lateByToday('2025-11-28', now), 365)
  assert.equal(lateByToday('2026-12-01', now), null) // a date ahead of today
  assert.equal(lateByToday('', now), null) // a date that is still being typed
})

test('the year’s count reads as a sentence, and says nothing when there is nothing to say', () => {
  assert.equal(lateSentence({ count: 0, of: 12 }), null)
  assert.equal(lateSentence({ count: 0, of: 0 }), null)
  assert.equal(
    lateSentence({ count: 5, of: 42 }),
    '5 of 42 entries were logged more than a week after their date.',
  )
  assert.equal(
    lateSentence({ count: 1, of: 42 }),
    '1 of 42 entries was logged more than a week after its date.',
  )
  assert.equal(
    lateSentence({ count: 3, of: 3 }),
    'All 3 entries were logged more than a week after their date.',
  )
  assert.equal(
    lateSentence({ count: 1, of: 1 }),
    'The only entry was logged more than a week after its date.',
  )
})
