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

test('meals are counted by kind, with the deductible half', () => {
  const s = summarize(
    [
      expense('2026-02-01', 'Meals (50%)', 40, {
        fields: {
          date: '2026-02-01',
          category: 'Meals (50%)',
          amount: 40,
          mealType: 'Business associate',
          businessAssociates: 'Jane Park',
        },
      }),
      expense('2026-02-02', 'Meals (50%)', 25, {
        fields: {
          date: '2026-02-02',
          category: 'Meals (50%)',
          amount: 25,
          mealType: 'Travel',
          travelDestination: 'Denver',
          travelStart: '2026-02-01',
          travelEnd: '2026-02-03',
        },
      }),
      expense('2026-02-03', 'Supplies', 10),
    ],
    2026,
  )
  assert.deepEqual(s.meals, {
    count: 2,
    cents: 6500,
    withAssociate: 1,
    onTravel: 1,
    deductibleCents: 3250,
  })
  assert.equal(s.gaps.total, 0)
})

test('what is missing from meals and trips is counted by kind, so it can be asked for', () => {
  const s = summarize(
    [
      expense('2026-02-01', 'Meals (50%)', 40),
      expense('2026-02-02', 'Meals (50%)', 40, {
        fields: {
          date: '2026-02-02',
          category: 'Meals (50%)',
          amount: 40,
          mealType: 'Business associate',
        },
      }),
      expense('2026-02-03', 'Travel', 300),
      expense('2026-02-04', 'Supplies', 10),
    ],
    2026,
  )
  assert.deepEqual(s.gaps, {
    'meal-type': 1,
    associates: 1,
    destination: 1,
    'travel-dates': 1,
    'vehicle-info': 0,
    'gift-recipient': 0,
    total: 4,
  })
})

test('mileage is broken out by vehicle, with what the odometer covers', () => {
  const t = (date, miles, extra) => ({
    ...trip(date, miles, 0.7),
    fields: { date, from: 'a', to: 'b', miles, rate: 0.7, ...extra },
  })
  const s = summarize(
    [
      t('2026-01-02', 10, { vehicle: 'Civic', odometerStart: 1000, odometerEnd: 1010 }),
      t('2026-02-02', 20, { vehicle: 'Civic', odometerStart: 1100, odometerEnd: 1120 }),
    ],
    2026,
  )
  assert.equal(s.vehicles.length, 1)
  assert.equal(s.vehicles[0].miles, 30)
  assert.equal(s.vehicles[0].odometer.span, 120)
})

test('each vehicle carries its Part IV record, with the business miles taken from its trips', () => {
  const t = (date, miles, vehicle) => ({
    ...trip(date, miles, 0.7),
    fields: { date, from: 'a', to: 'b', miles, rate: 0.7, vehicle },
  })
  const record = (year, vehicle, over = {}) => ({
    id: 'r1',
    fields: {
      year,
      vehicle,
      placedInService: '2024-05-01',
      odometerStart: 1000,
      odometerEnd: 2000,
      commutingMiles: 100,
      availableOffDuty: 'Yes',
      otherVehicle: 'No',
      hasEvidence: 'Yes',
      evidenceWritten: 'Yes',
      ...over,
    },
  })
  const s = summarize([t('2026-01-02', 300, 'Civic'), t('2026-02-02', 200, 'civic')], 2026, [
    record(2026, 'CIVIC'),
    record(2025, 'Civic', { odometerEnd: 999 }),
  ])
  assert.equal(s.vehicles.length, 1, 'names match ignoring case; another year is not this one')
  assert.equal(s.vehicles[0].partIV.businessMiles, 500)
  assert.equal(s.vehicles[0].partIV.otherMiles, 400)
  assert.equal(s.gaps['vehicle-info'], 0)
})

test('a vehicle with trips and no record, or an unfinished one, is something to finish', () => {
  const t = (date, miles, vehicle) => ({
    ...trip(date, miles, 0.7),
    fields: { date, from: 'a', to: 'b', miles, rate: 0.7, vehicle },
  })
  const none = summarize([t('2026-01-02', 10, 'Civic')], 2026, [])
  assert.equal(none.vehicles[0].record, null)
  assert.equal(none.gaps['vehicle-info'], 1)
  const unfinished = summarize([t('2026-01-02', 10, 'Civic')], 2026, [
    { id: 'r1', fields: { year: 2026, vehicle: 'Civic' } },
  ])
  assert.equal(unfinished.gaps['vehicle-info'], 1)
})

test('a record for a vehicle with no trips this year is still listed, and asks for nothing', () => {
  const s = summarize([expense('2026-01-01', 'Supplies', 1)], 2026, [
    { id: 'r1', fields: { year: 2026, vehicle: 'Truck' } },
  ])
  assert.equal(s.vehicles.length, 1)
  assert.equal(s.vehicles[0].trips, 0)
  assert.equal(s.gaps['vehicle-info'], 0)
})

test('gifts count at $25 a person: more to one person is not deductible, to several is', () => {
  const gift = (date, amount, who) =>
    expense(date, 'Business gifts', amount, {
      fields: { date, vendor: 'Shop', category: 'Business gifts', amount, businessAssociates: who },
    })
  const s = summarize(
    [
      gift('2026-03-01', 20, 'Jane Park'),
      gift('2026-06-01', 30, 'jane park'),
      gift('2026-07-01', 100, 'Tom Lee'),
      gift('2026-08-01', 10, 'Ann Wu'),
    ],
    2026,
  )
  // Jane: $50 -> $25. Tom: $100 -> $25. Ann: $10.
  assert.equal(s.gifts.deductibleCents, 6000)
  assert.equal(s.gifts.cents, 16000)
  assert.deepEqual(
    s.gifts.over.map((g) => g.recipient),
    ['Jane Park', 'Tom Lee'],
  )
  const row = s.byCategory.find((r) => r.category === 'Business gifts')
  assert.equal(row.deductibleCents, 6000)
  assert.equal(s.deductibleExpenseCents, 6000)
})

test('a gift with nobody named is asked about, and each one stands alone for the limit', () => {
  const s = summarize(
    [expense('2026-03-01', 'Business gifts', 40), expense('2026-03-02', 'Business gifts', 40)],
    2026,
  )
  assert.equal(s.gaps['gift-recipient'], 2)
  assert.equal(s.gifts.deductibleCents, 5000)
  assert.deepEqual(s.gifts.over, [])
})

test('contractors paid the 1099-NEC amount are marked, by the year’s threshold', () => {
  const pay = (date, amount, vendor) =>
    expense(date, 'Contract labor', amount, {
      fields: { date, vendor, category: 'Contract labor', amount },
    })
  const entries = [
    pay('2026-02-01', 1500, 'Dana Reyes'),
    pay('2026-05-01', 600, 'dana reyes'),
    pay('2026-05-02', 1999.99, 'Lee Co'),
  ]
  const s2026 = summarize(entries, 2026)
  assert.equal(s2026.contractors.thresholdCents, 200000)
  assert.deepEqual(
    s2026.contractors.payees.map((p) => [p.payee, p.cents, p.reportable]),
    [
      ['Dana Reyes', 210000, true],
      ['Lee Co', 199999, false],
    ],
  )
  const old = entries.map((e) => ({
    ...e,
    fields: { ...e.fields, date: e.fields.date.replace('2026', '2025') },
  }))
  const s2025 = summarize(old, 2025)
  assert.equal(s2025.contractors.thresholdCents, 60000)
  assert.ok(s2025.contractors.payees.every((p) => p.reportable))
})

test('equipment bought for more than the safe-harbor amount is pointed out', () => {
  const buy = (date, amount) =>
    expense(date, 'Equipment & tools', amount, {
      fields: { date, vendor: 'Dell', category: 'Equipment & tools', amount },
    })
  const s = summarize(
    [buy('2026-02-01', 2500), buy('2026-03-01', 2500.01), buy('2026-04-01', 4000)],
    2026,
  )
  assert.deepEqual(
    s.bigPurchases.map((p) => p.cents),
    [250001, 400000],
  )
})

// --- income -------------------------------------------------------------------

const earned = (date, amount, over = {}) => ({
  type: 'income',
  loggedAt: `${date}T10:00:00Z`,
  fields: {
    date,
    payer: 'Acme Corp',
    amount,
    kind: 'Client or customer payment',
    receivedVia: 'Bank transfer',
    form: '1099-NEC',
    ...over,
  },
})

test('income is split across Schedule C’s lines: sales, minus refunds given, plus other income', () => {
  const s = summarize(
    [
      earned('2026-03-01', 1000),
      earned('2026-03-02', 200, { kind: 'Platform earnings', payer: 'DoorDash', form: '1099-K' }),
      earned('2026-03-03', 50, { kind: 'Tips', payer: 'Cash tips', form: '' }),
      earned('2026-03-04', 30, { kind: 'Other business income', payer: 'Bank', form: '' }),
      earned('2026-03-05', 80, { kind: 'Refund or return given', payer: 'A customer', form: '' }),
    ],
    2026,
  )
  assert.equal(s.income.line1Cents, 125000)
  assert.equal(s.income.line2Cents, 8000)
  assert.equal(s.income.line6Cents, 3000)
  assert.equal(s.income.grossIncomeCents, 120000) // 1250 - 80 + 30
  assert.equal(s.income.count, 5)
})

test('income is grouped by kind and by payer, biggest first, and the refund reduces its payer', () => {
  const s = summarize(
    [
      earned('2026-03-01', 1000),
      earned('2026-04-01', 500, { payer: 'acme corp' }),
      earned('2026-03-02', 200, { kind: 'Platform earnings', payer: 'DoorDash' }),
      earned('2026-03-05', 80, { kind: 'Refund or return given', payer: 'DoorDash' }),
    ],
    2026,
  )
  assert.deepEqual(s.income.byKind[0], {
    kind: 'Client or customer payment',
    cents: 150000,
    count: 2,
  })
  assert.deepEqual(
    s.income.byPayer.map((p) => [p.payer, p.cents, p.count]),
    [
      ['Acme Corp', 150000, 2],
      ['DoorDash', 12000, 2],
    ],
  )
})

test('what was expected on each form is totalled, to compare with the forms that arrive', () => {
  const s = summarize(
    [
      earned('2026-03-01', 1000),
      earned('2026-03-02', 500),
      earned('2026-03-03', 200, { form: '1099-K' }),
      earned('2026-03-04', 70, { form: '' }),
    ],
    2026,
  )
  assert.deepEqual(s.income.byForm, [
    { form: '1099-NEC', cents: 150000 },
    { form: '1099-K', cents: 20000 },
  ])
})

test('income lands in its month, and is not counted as spending or mileage', () => {
  const s = summarize([earned('2026-03-01', 300), expense('2026-03-02', 'Supplies', 40)], 2026)
  assert.equal(s.byMonth[2].incomeCents, 30000)
  assert.equal(s.expenseCents, 4000)
  assert.equal(s.mileage.trips, 0)
  assert.equal(s.byMonth[2].count, 2)
})

test('profit is income less what is deductible, with meals at half, and the mileage deduction', () => {
  const s = summarize(
    [
      earned('2026-03-01', 1000),
      expense('2026-03-02', 'Supplies', 100),
      expense('2026-03-03', 'Meals (50%)', 60),
      trip('2026-03-04', 100, 0.7),
    ],
    2026,
  )
  // 1000 - 100 - 30 (half of 60) - 70 (100 mi at 70c)
  assert.equal(s.profitCents, 80000)
})

test('a year with no income has a loss equal to what was deductible', () => {
  const s = summarize([expense('2026-03-02', 'Supplies', 100)], 2026)
  assert.equal(s.income.count, 0)
  assert.equal(s.profitCents, -10000)
})

test('profit takes off the deductions worked out elsewhere, such as depreciation and amortization', () => {
  const entries = [earned('2026-03-01', 1000), expense('2026-03-02', 'Supplies', 100)]
  const plain = summarize(entries, 2026)
  assert.equal(plain.profitCents, 90000)
  assert.equal(plain.profitBeforeExtrasCents, 90000)
  const withExtras = summarize(entries, 2026, [], { deductionsCents: 25000 })
  assert.equal(withExtras.profitCents, 65000)
  assert.equal(withExtras.profitBeforeExtrasCents, 90000, 'the figure before them is still there')
})

test('the year says how many of its entries were logged more than a week after their date', () => {
  const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString()
  const logged = (date, loggedAt) => ({ ...expense(date, 'Supplies', 5), loggedAt })
  const s = summarize(
    [
      logged('2026-03-01', at(2026, 3, 1)), // the same day
      logged('2026-03-02', at(2026, 3, 9)), // 7 days: still at or near the time
      logged('2026-03-02', at(2026, 3, 10)), // 8 days
      { ...trip('2026-02-01', 10, 0.7), loggedAt: at(2026, 11, 28) }, // 300 days
      logged('2025-01-01', at(2026, 11, 28)), // another year: not counted in 2026
    ],
    2026,
  )
  assert.deepEqual(s.late, { count: 2, of: 4 })
})

test('a year with nothing in it has nothing added later', () => {
  assert.deepEqual(summarize([], 2026).late, { count: 0, of: 0 })
})
