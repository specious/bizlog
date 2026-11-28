import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HOME_OFFICE_HEADERS,
  REGULAR,
  SIMPLIFIED,
  buildHomeOfficeRow,
  homeOfficeDeduction,
  homeOfficeProblems,
  parseHomeOfficeRow,
  sameHomeOfficeFields,
} from '../src/lib/home-office.js'

const simplified = { year: 2026, method: SIMPLIFIED, officeSqFt: 180 }
const regular = {
  year: 2026,
  method: REGULAR,
  officeSqFt: 200,
  homeSqFt: 2000,
  months: 12,
  mortgageInterest: 9000,
  realEstateTaxes: 3000,
  insurance: 1200,
  rent: '',
  repairs: 800,
  utilities: 4000,
  otherExpenses: '',
  homeBasis: '',
  firstUsed: '',
  carryover: '',
}
const BIG = 10000000 // a profit that limits nothing

test('simplified: $5 a square foot', () => {
  const d = homeOfficeDeduction(simplified, 2026, BIG)
  assert.equal(d.rawCents, 90000)
  assert.equal(d.allowedCents, 90000)
  assert.equal(d.limited, false)
})

test('simplified: only 300 square feet count, so $1,500 at most', () => {
  const d = homeOfficeDeduction({ ...simplified, officeSqFt: 450 }, 2026, BIG)
  assert.equal(d.allowedCents, 150000)
  assert.match(d.notes[0], /300 square feet/)
})

test('simplified: the business’s profit limits it, and the rest is not carried forward', () => {
  const d = homeOfficeDeduction(simplified, 2026, 40000)
  assert.equal(d.allowedCents, 40000)
  assert.equal(d.limited, true)
  assert.equal(d.carryoverCents, 0)
  assert.equal(homeOfficeDeduction(simplified, 2026, -500).allowedCents, 0, 'a loss allows nothing')
})

test('regular: the business percentage of the year’s home expenses', () => {
  // 200 of 2,000 square feet is 10%; expenses of 18,000 give 1,800.
  const d = homeOfficeDeduction(regular, 2026, BIG)
  assert.equal(d.businessPercent, 10)
  assert.equal(d.expenseCents, 180000)
  assert.equal(d.allowedCents, 180000)
})

test('regular: a part year takes that part of the expenses', () => {
  const d = homeOfficeDeduction({ ...regular, months: 6 }, 2026, BIG)
  assert.equal(d.expenseCents, 90000)
})

test('regular: the home’s depreciation is 39-year property by the month first used', () => {
  // $300,000 of building, 10% business, first used in January 2026: 2.461% of 30,000.
  const d = homeOfficeDeduction(
    { ...regular, homeBasis: 300000, firstUsed: '2026-01-15' },
    2026,
    BIG,
  )
  assert.equal(d.depreciationCents, 73830)
  assert.equal(d.allowedCents, 180000 + 73830)
  const next = homeOfficeDeduction(
    { ...regular, homeBasis: 300000, firstUsed: '2026-01-15' },
    2027,
    BIG,
  )
  assert.equal(next.depreciationCents, 76920) // 2.564% of 30,000
})

test('regular: a carryover from last year is added, and what the profit does not allow carries on', () => {
  const d = homeOfficeDeduction({ ...regular, carryover: 500 }, 2026, 100000)
  assert.equal(d.rawCents, 180000 + 50000)
  assert.equal(d.allowedCents, 100000)
  assert.equal(d.carryoverCents, 130000)
  assert.equal(d.limited, true)
  assert.match(d.notes[0], /carries to next year/)
})

test('regular: the percentage never passes 100', () => {
  assert.equal(
    homeOfficeDeduction({ ...regular, officeSqFt: 5000 }, 2026, BIG).businessPercent,
    100,
  )
})

test('an empty months figure means the whole year', () => {
  assert.equal(homeOfficeDeduction({ ...regular, months: '' }, 2026, BIG).expenseCents, 180000)
})

test('a record round-trips through a row, an empty figure staying empty', () => {
  const row = buildHomeOfficeRow(regular, 'a1b2c3d4', 't')
  assert.equal(row.length, HOME_OFFICE_HEADERS.length)
  const back = parseHomeOfficeRow(
    row.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c)),
    2,
  )
  assert.deepEqual(back.fields, { ...regular, notes: '' })
  assert.equal(back.fields.rent, '', 'not zero')
  assert.ok(sameHomeOfficeFields(regular, { ...regular, officeSqFt: '200.0' }))
  assert.ok(!sameHomeOfficeFields(regular, { ...regular, rent: 0 }))
})

test('what cannot be saved is said in a sentence', () => {
  const today = '2026-11-17'
  assert.deepEqual(homeOfficeProblems(simplified, today), [])
  assert.deepEqual(homeOfficeProblems(regular, today), [])
  assert.match(homeOfficeProblems({ ...simplified, officeSqFt: '' }, today)[0], /square feet/)
  assert.match(homeOfficeProblems({ ...regular, homeSqFt: '' }, today)[0], /whole home/)
  assert.match(
    homeOfficeProblems({ ...regular, officeSqFt: 3000 }, today)[0],
    /bigger than the home/,
  )
  assert.match(homeOfficeProblems({ ...regular, months: 13 }, today)[0], /1 to 12/)
  assert.match(homeOfficeProblems({ ...regular, homeBasis: 300000 }, today)[0], /first used/)
  assert.match(homeOfficeProblems({ ...regular, method: '' }, today)[0], /method/)
})
