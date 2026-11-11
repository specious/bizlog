import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  daysBetween,
  findDuplicateFiles,
  findDuplicates,
  normalizeText,
  similarity,
} from '../src/lib/duplicates.js'

const expense = (id, over = {}) => ({
  id,
  type: 'expense',
  loggedAt: '2026-09-18T10:00:00Z',
  fields: {
    date: '2026-09-18',
    vendor: 'Office Depot',
    amount: 12.5,
    description: 'printer paper',
    ...over,
  },
})
const trip = (id, over = {}) => ({
  id,
  type: 'mileage',
  loggedAt: '2026-09-18T10:00:00Z',
  fields: {
    date: '2026-09-18',
    from: 'Home office',
    to: 'Client site',
    purpose: 'site visit',
    miles: 12.4,
    ...over,
  },
})
const levels = (found) => found.map((f) => [f.entry.id, f.level])

test('vendors are compared with case, punctuation, suffixes and store numbers set aside', () => {
  assert.equal(normalizeText('The Home Depot #4412'), 'home depot')
  assert.equal(normalizeText('Café  Noir, LLC'), 'cafe noir')
  assert.equal(normalizeText("Joe's Pizza & Subs"), 'joe s pizza and subs')
  assert.equal(similarity('Home Depot', 'THE HOME DEPOT #4412'), 1)
  assert.ok(similarity('Home Depot', 'Home Depot Garden Center') >= 0.85, 'one inside the other')
  assert.ok(similarity('Staples', 'Staplse') >= 0.85, 'a typo')
  assert.ok(similarity('Staples', 'Starbucks') < 0.6)
  assert.equal(similarity('', 'Staples'), 0)
})

test('days between dates ignores time zones and counts across month ends', () => {
  assert.equal(daysBetween('2026-09-18', '2026-09-18'), 0)
  assert.equal(daysBetween('2026-09-30', '2026-10-02'), 2)
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2, 'across a clock change')
  assert.equal(daysBetween('', '2026-03-09'), Infinity)
})

test('the same amount at the same place on the same day is a likely duplicate', () => {
  const found = findDuplicates(expense('new', { vendor: 'the office depot #12' }), [expense('old')])
  assert.deepEqual(levels(found), [['old', 'likely']])
})

test('the same place and day with a different amount is not', () => {
  assert.deepEqual(findDuplicates(expense('new', { amount: 13 }), [expense('old')]), [])
})

test('the same amount and vendor on another day is not, unless the purpose also agrees and it is close', () => {
  const near = expense('old', { date: '2026-09-16' })
  assert.deepEqual(levels(findDuplicates(expense('new'), [near])), [['old', 'possible']])
  assert.deepEqual(
    findDuplicates(expense('new', { description: 'client lunch' }), [near]),
    [],
    'another purpose: a second purchase',
  )
  assert.deepEqual(findDuplicates(expense('new'), [expense('old', { date: '2026-09-10' })]), [])
})

test('someone who buys the same thing all the time is not asked about near dates, only same-day repeats', () => {
  const regular = ['2026-09-14', '2026-09-15', '2026-09-16'].map((date, i) =>
    expense(`r${i}`, { date, vendor: 'Starbucks', amount: 4.5 }),
  )
  const next = expense('new', { vendor: 'Starbucks', amount: 4.5, date: '2026-09-17' })
  assert.deepEqual(findDuplicates(next, regular), [])
  const again = { ...next, fields: { ...next.fields, date: '2026-09-16' } }
  assert.deepEqual(levels(findDuplicates(again, regular)), [['r2', 'likely']])
})

test('a vendor written differently is a possible match when the day and amount agree', () => {
  const found = findDuplicates(expense('new', { vendor: 'Office Depo' }), [
    expense('old', { vendor: 'OfficeDepot Inc' }),
  ])
  assert.equal(found[0].entry.id, 'old')
})

test('the same file attached twice is a likely duplicate whatever else differs', () => {
  const other = expense('old', { vendor: 'Something else', amount: 99, date: '2026-01-01' })
  const found = findDuplicates(expense('new'), [other], { fileMatches: new Set(['old']) })
  assert.deepEqual(levels(found), [['old', 'likely']])
  assert.equal(found[0].sameFile, true)
})

test('an entry is never a duplicate of itself, and types are not mixed', () => {
  assert.deepEqual(findDuplicates(expense('same'), [expense('same')], { excludeId: 'same' }), [])
  assert.deepEqual(findDuplicates(expense('new'), [trip('t')]), [])
})

test('near misses are listed nearest first, and dropped when something is surely the same', () => {
  const near = [expense('d', { date: '2026-09-16' }), expense('a', { date: '2026-09-17' })]
  assert.deepEqual(levels(findDuplicates(expense('new'), near)), [
    ['a', 'possible'],
    ['d', 'possible'],
  ])
  assert.deepEqual(levels(findDuplicates(expense('new'), [...near, expense('b')])), [
    ['b', 'likely'],
  ])
})

test('a trip over the same route and distance on the same day is a duplicate; its return leg is not', () => {
  assert.deepEqual(levels(findDuplicates(trip('new'), [trip('old')])), [['old', 'likely']])
  const returnLeg = trip('new', { from: 'Client site', to: 'Home office' })
  assert.deepEqual(findDuplicates(returnLeg, [trip('old')]), [])
  assert.deepEqual(findDuplicates(trip('new', { miles: 30 }), [trip('old')]), [])
  assert.deepEqual(findDuplicates(trip('new', { miles: 12.45 }), [trip('old')]).length, 1)
})

test('identical files are found by content, and only files of the same size are even read', async () => {
  const bytes = (...n) => new File([new Uint8Array(n)], 'r.pdf')
  const pool = [
    { id: 'same', files: [bytes(1, 2, 3, 4)] },
    { id: 'samesize', files: [bytes(9, 9, 9, 9)] },
    { id: 'other', files: [bytes(1, 2)] },
    { id: 'none' },
  ]
  const matches = await findDuplicateFiles([bytes(1, 2, 3, 4)], pool)
  assert.deepEqual([...matches], ['same'])
  assert.equal((await findDuplicateFiles([], pool)).size, 0)
})
