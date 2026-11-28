import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HALF_YEAR,
  MID_QUARTER,
  NONRESIDENTIAL_REAL_FIRST_YEAR,
  NONRESIDENTIAL_REAL_MIDDLE_YEAR,
} from '../src/lib/macrs-tables.js'
import {
  amortizationFor,
  assetDeduction,
  basisCents,
  registerForYear,
  section179Cents,
  specialAllowance,
  startupDeductionCents,
  usesMidQuarter,
} from '../src/lib/depreciation.js'

// An asset the way the register holds one. Dollars, not cents, as typed.
const asset = (over) => ({
  description: 'thing',
  class: '5-year property',
  acquired: '',
  placed: '2022-06-01',
  cost: 10000,
  businessUse: 100,
  section179: 0,
  specialAllowance: 'None', // the older worked examples take no special allowance
  election: '',
  disposed: '',
  ...over,
})
const dollars = (x) => Math.round(x / 100)

// --- the tables -----------------------------------------------------------------------

test('every column of every MACRS table adds up to exactly 100', () => {
  const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 1000) / 1000
  for (const [years, col] of Object.entries(HALF_YEAR))
    assert.equal(sum(col), 100, `A-1 ${years}-year`)
  for (const [quarter, table] of Object.entries(MID_QUARTER)) {
    for (const [years, col] of Object.entries(table)) {
      assert.equal(sum(col), 100, `mid-quarter, quarter ${quarter}, ${years}-year`)
    }
  }
})

test('each column has one more entry than the recovery period (the half-year or quarter at the end)', () => {
  const lengths = { 3: 4, 5: 6, 7: 8, 10: 11, 15: 16, 20: 21 }
  for (const [years, n] of Object.entries(lengths)) {
    assert.equal(HALF_YEAR[years].length, n)
    for (const quarter of [1, 2, 3, 4]) assert.equal(MID_QUARTER[quarter][years].length, n)
  }
})

test('the 39-year table: a January purchase and a December one, over their 40 years, each add up to 100', () => {
  for (const month of [1, 6, 12]) {
    const first = NONRESIDENTIAL_REAL_FIRST_YEAR[month - 1]
    const last = NONRESIDENTIAL_REAL_FIRST_YEAR[12 - month]
    const total = first + 38 * NONRESIDENTIAL_REAL_MIDDLE_YEAR + last
    assert.equal(Math.round(total * 1000) / 1000, 100, `month ${month}`)
  }
})

test('a few entries as the IRS published them', () => {
  assert.deepEqual(HALF_YEAR[5], [20, 32, 19.2, 11.52, 11.52, 5.76])
  assert.deepEqual(HALF_YEAR[7].slice(0, 3), [14.29, 24.49, 17.49])
  assert.deepEqual(MID_QUARTER[4][5].slice(0, 3), [5, 38, 22.8])
  assert.deepEqual(MID_QUARTER[1][7].slice(0, 2), [25, 21.43])
  assert.deepEqual(MID_QUARTER[3][7].slice(0, 2), [10.71, 25.51])
})

// --- Publication 946's worked examples ---------------------------------------------------

test('Pub. 946: a mid-quarter year — machine, furniture and computer, first two years', () => {
  // $10,000 in all, $5,000 of it (the computer) in the fourth quarter: more than 40%.
  const register = [
    asset({ description: 'machine', class: '7-year property', cost: 4000, placed: '2022-02-10' }),
    asset({ description: 'furniture', class: '7-year property', cost: 1000, placed: '2022-08-20' }),
    asset({ description: 'computer', class: '5-year property', cost: 5000, placed: '2022-12-05' }),
  ]
  assert.equal(usesMidQuarter(register, 2022), true)
  const d = (i, year) => dollars(assetDeduction(register[i], year, register).totalCents)
  assert.deepEqual([d(0, 2022), d(0, 2023)], [1000, 857])
  assert.deepEqual([d(1, 2022), d(1, 2023)], [107, 255])
  assert.deepEqual([d(2, 2022), d(2, 2023)], [250, 1900])
})

test('Pub. 946: one 5-year asset placed in service in December: 5%, then 38%, then 22.8%', () => {
  const only = [asset({ placed: '2022-12-02' })]
  const d = (year) => dollars(assetDeduction(only[0], year, only).totalCents)
  assert.deepEqual([d(2022), d(2023), d(2024)], [500, 3800, 2280])
})

test('Pub. 946: the year it is disposed of, a mid-quarter asset gets 37.5% of a full year if sold in April', () => {
  const only = [asset({ placed: '2022-12-02', disposed: '2025-04-06' })]
  // Year 4's 13.68% of $10,000 is $1,368; April is the second quarter, 37.5% of it.
  assert.equal(dollars(assetDeduction(only[0], 2025, only).totalCents), 513)
  assert.equal(assetDeduction(only[0], 2026, only).totalCents, 0, 'and nothing after')
})

test('a half-year asset: the table’s six years on $10,000', () => {
  const only = [asset({ placed: '2022-06-15' })]
  const years = [2022, 2023, 2024, 2025, 2026, 2027, 2028]
  assert.deepEqual(
    years.map((y) => dollars(assetDeduction(only[0], y, only).totalCents)),
    [2000, 3200, 1920, 1152, 1152, 576, 0],
  )
  assert.equal(assetDeduction(only[0], 2022, only).convention, 'HY')
})

test('the whole recovery adds up to the whole basis', () => {
  const only = [asset({ placed: '2022-06-15', cost: 12345.67, class: '7-year property' })]
  let total = 0
  for (let y = 2022; y <= 2035; y++) total += assetDeduction(only[0], y, only).totalCents
  assert.ok(Math.abs(total - 1234567) <= 3, `depreciated ${total} of 1234567 cents`)
})

test('the half-year disposal year is half of the full year', () => {
  const only = [asset({ placed: '2022-06-15', disposed: '2024-09-01' })]
  assert.equal(dollars(assetDeduction(only[0], 2024, only).totalCents), 960) // half of 1,920
})

// --- the convention test ------------------------------------------------------------------

test('a fourth quarter that is 40% or less of the year keeps the half-year convention', () => {
  const register = [
    asset({ class: '7-year property', cost: 6000, placed: '2022-03-01' }),
    asset({ cost: 4000, placed: '2022-11-01' }),
  ]
  assert.equal(usesMidQuarter(register, 2022), false, '40% exactly is not more than 40%')
  register[1].cost = 4001
  assert.equal(usesMidQuarter(register, 2022), true)
})

test('section 179 reduces the basis the 40% test looks at; the special allowance does not', () => {
  // $5,000 in the fourth quarter of $10,000 would be 50%; expensing $2,500 of it under 179 makes it 2,500 of 7,500.
  const register = [
    asset({ class: '7-year property', cost: 5000, placed: '2022-03-01' }),
    asset({ cost: 5000, placed: '2022-12-01', section179: 2500 }),
  ]
  assert.equal(usesMidQuarter(register, 2022), false)
  // The special allowance leaves the test alone: a 100%-bonus asset in the fourth quarter still counts in full.
  const bonus = [
    asset({
      class: '7-year property',
      cost: 5000,
      placed: '2026-03-01',
      acquired: '2026-02-01',
      specialAllowance: 'Full',
    }),
    asset({ cost: 5000, placed: '2026-12-01', acquired: '2026-11-01', specialAllowance: 'Full' }),
  ]
  assert.equal(usesMidQuarter(bonus, 2026), true)
})

test('only the year’s own personal property is counted: not real property, and not what was sold the same year', () => {
  const register = [
    asset({ cost: 1000, placed: '2022-02-01' }),
    asset({ class: '39-year nonresidential real property', cost: 90000, placed: '2022-12-01' }),
    asset({ cost: 90000, placed: '2022-12-01', disposed: '2022-12-20' }),
  ]
  assert.equal(usesMidQuarter(register, 2022), false)
})

// --- section 179 and the special allowance --------------------------------------------------

test('section 179 comes off the basis, and never more than the basis', () => {
  assert.equal(section179Cents(asset({ cost: 1000, section179: 400 })), 40000)
  assert.equal(section179Cents(asset({ cost: 1000, section179: 5000 })), 100000)
  assert.equal(
    section179Cents(asset({ class: '39-year nonresidential real property', section179: 400 })),
    0,
  )
})

test('the part of the cost used for something else is not depreciated', () => {
  assert.equal(basisCents(asset({ cost: 1000, businessUse: 60 })), 60000)
  assert.equal(
    basisCents(asset({ cost: 1000, businessUse: '' })),
    100000,
    'no figure means all business',
  )
  assert.equal(basisCents(asset({ cost: 1000, businessUse: 150 })), 100000)
})

test('the special allowance by date: 100% for new purchases, 40% in 2025 for older ones, otherwise not applied', () => {
  const full = { specialAllowance: 'Full', cost: 100000 }
  assert.equal(
    specialAllowance(asset({ ...full, acquired: '2025-05-01', placed: '2025-06-01' })).percent,
    100,
  )
  assert.equal(
    specialAllowance(asset({ ...full, acquired: '2025-01-20', placed: '2025-01-20' })).percent,
    100,
  )
  assert.equal(
    specialAllowance(asset({ ...full, acquired: '2025-01-19', placed: '2025-03-01' })).percent,
    40,
  )
  assert.equal(
    specialAllowance(asset({ ...full, acquired: '2024-12-01', placed: '2024-12-15' })).percent,
    0,
  )
  assert.match(
    specialAllowance(asset({ ...full, acquired: '2024-12-01', placed: '2024-12-15' })).note,
    /isn’t applied/,
  )
  assert.equal(
    specialAllowance(asset({ ...full, acquired: '2024-12-01', placed: '2026-02-01' })).percent,
    0,
  )
  assert.equal(
    specialAllowance(
      asset({ ...full, specialAllowance: 'None', acquired: '2025-05-01', placed: '2025-06-01' }),
    ).percent,
    0,
  )
  assert.equal(
    specialAllowance(
      asset({
        ...full,
        class: '39-year nonresidential real property',
        acquired: '2025-05-01',
        placed: '2025-06-01',
      }),
    ).percent,
    0,
  )
})

test('a 100% special allowance deducts the whole cost in the first year and leaves nothing for MACRS', () => {
  const a = asset({
    class: '7-year property',
    cost: 50000,
    acquired: '2025-05-01',
    placed: '2025-06-01',
    specialAllowance: 'Full',
  })
  const d = assetDeduction(a, 2025, [a])
  assert.equal(dollars(d.specialCents), 50000)
  assert.equal(d.macrsCents, 0)
  assert.equal(assetDeduction(a, 2026, [a]).totalCents, 0)
})

test('electing out of the special allowance leaves MACRS to depreciate it', () => {
  const a = asset({
    class: '7-year property',
    cost: 50000,
    acquired: '2025-05-01',
    placed: '2025-06-01',
    specialAllowance: 'None',
  })
  assert.equal(dollars(assetDeduction(a, 2025, [a]).totalCents), 7145) // 14.29% of 50,000
})

test('section 179 first, then the special allowance on what is left, then MACRS on the rest', () => {
  const a = asset({
    class: '7-year property',
    cost: 50000,
    section179: 10000,
    acquired: '2025-05-01',
    placed: '2025-06-01',
    specialAllowance: 'Full',
  })
  const d = assetDeduction(a, 2025, [a])
  assert.deepEqual(
    [dollars(d.section179Cents), dollars(d.specialCents), d.macrsCents],
    [10000, 40000, 0],
  )
  const none = { ...a, specialAllowance: 'None' }
  const e = assetDeduction(none, 2025, [none])
  assert.deepEqual(
    [dollars(e.section179Cents), dollars(e.specialCents), dollars(e.macrsCents)],
    [10000, 0, 5716],
  ) // 14.29% of 40,000
})

test('the 40% allowance for something bought before 20 January 2025 and used in 2025', () => {
  const a = asset({
    class: '7-year property',
    cost: 100000,
    acquired: '2025-01-10',
    placed: '2025-03-01',
    specialAllowance: 'Full',
  })
  const d = assetDeduction(a, 2025, [a])
  assert.equal(dollars(d.specialCents), 40000)
  assert.equal(dollars(d.macrsCents), 8574) // 14.29% of the remaining 60,000
})

// --- real property ----------------------------------------------------------------------------

test('39-year property: the table’s first-year figure for the month, then 2.564% a year', () => {
  const a = asset({
    class: '39-year nonresidential real property',
    cost: 100000,
    placed: '2023-01-10',
  })
  const d = (y) => dollars(assetDeduction(a, y, [a]).totalCents)
  assert.deepEqual([d(2023), d(2024), d(2025)], [2461, 2564, 2564])
  assert.equal(assetDeduction(a, 2023, [a]).convention, 'MM')
  const dec = asset({
    class: '39-year nonresidential real property',
    cost: 100000,
    placed: '2023-12-10',
  })
  assert.equal(dollars(assetDeduction(dec, 2023, [dec]).totalCents), 107)
})

test('39-year property sold in the year: (months - 0.5) / 12 of a full year', () => {
  const a = asset({
    class: '39-year nonresidential real property',
    cost: 100000,
    placed: '2023-01-10',
    disposed: '2025-03-02',
  })
  // 2.564% of 100,000 = 2,564, times 2.5/12.
  assert.equal(assetDeduction(a, 2025, [a]).totalCents, Math.round(256400 * (2.5 / 12)))
})

test('39-year property over its whole life adds up to the whole cost', () => {
  const a = asset({
    class: '39-year nonresidential real property',
    cost: 250000,
    placed: '2000-07-01',
  })
  let total = 0
  for (let y = 2000; y <= 2040; y++) total += assetDeduction(a, y, [a]).totalCents
  assert.ok(Math.abs(total - 25000000) <= 5)
})

// --- amortization -------------------------------------------------------------------------------

test('start-up costs: $5,000 now, the rest over 180 months from the month the business began', () => {
  const a = asset({ class: 'Start-up costs', cost: 20000, placed: '2026-04-10', election: '' })
  // $15,000 left over 180 months is $83.33 a month; April to December is 9 months.
  assert.equal(dollars(amortizationFor(a, 2026)), 5750)
  assert.equal(dollars(amortizationFor(a, 2027)), 1000)
  assert.equal(amortizationFor(a, 2025), 0)
})

test('start-up costs amortize to exactly what there was, over the 15 years', () => {
  const a = asset({ class: 'Start-up costs', cost: 20000.55, placed: '2026-04-10' })
  let total = 0
  for (let y = 2026; y <= 2042; y++) total += amortizationFor(a, y)
  assert.equal(total, 2000055)
  assert.equal(amortizationFor(a, 2043), 0)
})

test('the $5,000 falls dollar for dollar once the costs pass $50,000, and stops at zero', () => {
  assert.equal(startupDeductionCents(2000000), 500000)
  assert.equal(startupDeductionCents(500000), 500000)
  assert.equal(startupDeductionCents(300000), 300000, 'never more than the costs')
  assert.equal(startupDeductionCents(5200000), 300000)
  assert.equal(startupDeductionCents(5500000), 0)
  assert.equal(startupDeductionCents(9000000), 0)
})

test('electing to amortize everything puts the whole of it over 180 months', () => {
  const a = asset({
    class: 'Start-up costs',
    cost: 18000,
    placed: '2026-01-05',
    election: 'Amortize all',
  })
  assert.equal(dollars(amortizationFor(a, 2026)), 1200) // 18,000 * 12/180
})

test('a section 197 intangible: 180 months from the month acquired, no outright deduction', () => {
  const a = asset({ class: 'Section 197 intangible', cost: 18000, placed: '2026-07-15' })
  assert.equal(dollars(amortizationFor(a, 2026)), 600) // July to December: 6 months
  assert.equal(dollars(amortizationFor(a, 2027)), 1200)
})

// --- the register -----------------------------------------------------------------------------------

test('the register adds it up: depreciation for line 13, amortization apart', () => {
  const register = [
    asset({
      class: '7-year property',
      cost: 50000,
      acquired: '2026-02-01',
      placed: '2026-03-01',
      specialAllowance: 'Full',
      section179: 5000,
    }),
    asset({ class: 'Start-up costs', cost: 12000, placed: '2026-01-05' }),
  ]
  const r = registerForYear(register, 2026)
  assert.equal(dollars(r.depreciationCents), 50000) // 5,000 under 179 and 45,000 special allowance
  assert.equal(dollars(r.amortizationCents), 5000 + Math.round((7000 * 12) / 180))
  assert.equal(r.section179.electedCents, 500000)
  assert.equal(r.section179.known, true)
  assert.equal(r.section179.over, false)
})

test('section 179 over the year’s limit is flagged, using the limit and the phase-out for that year', () => {
  const big = [
    asset({ class: '7-year property', cost: 5000000, section179: 3000000, placed: '2026-05-01' }),
  ]
  const r = registerForYear(big, 2026)
  // 5,000,000 bought less the 4,090,000 threshold: the 2,560,000 limit falls by 910,000 to 1,650,000.
  assert.equal(r.section179.allowedCents, 165000000)
  assert.equal(r.section179.over, true)
  const unknown = registerForYear([asset({ placed: '2031-01-01', section179: 100 })], 2031)
  assert.equal(unknown.section179.known, false)
  assert.equal(unknown.section179.over, false, 'a year with no known limit is not called over')
})

test('an asset with no class or no date says what it needs and deducts nothing', () => {
  const a = asset({ class: '', placed: '' })
  const d = assetDeduction(a, 2026, [a])
  assert.equal(d.totalCents, 0)
  assert.match(d.notes[0], /class/)
})

test('an asset not yet in service deducts nothing, and one placed and sold in a year gets none', () => {
  const future = asset({ placed: '2027-03-01' })
  assert.equal(assetDeduction(future, 2026, [future]).totalCents, 0)
  const same = asset({ placed: '2026-03-01', disposed: '2026-09-01' })
  const d = assetDeduction(same, 2026, [same])
  assert.equal(d.totalCents, 0)
  assert.match(d.notes[0], /same year/)
})
