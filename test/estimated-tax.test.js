import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TAX_PAYMENT_HEADERS,
  TAX_YEAR_HEADERS,
  buildTaxPaymentRow,
  buildTaxYearRow,
  holidaysOf,
  installmentDates,
  installmentStatus,
  nextBusinessDay,
  parseTaxPaymentRow,
  parseTaxYearRow,
  sameTaxPaymentFields,
  sameTaxYearFields,
  taxPaymentProblems,
  taxYearProblems,
} from '../src/lib/estimated-tax.js'

const dues = (year) => installmentDates(year).map((i) => i.due)

test('the installment dates match the ones the IRS published, weekends and holidays included', () => {
  // 2022: April 15 was the observed Emancipation Day; January 16, 2023 was Martin Luther King Jr. Day.
  assert.deepEqual(dues(2022), ['2022-04-18', '2022-06-15', '2022-09-15', '2023-01-17'])
  // 2023: April 15 was a Saturday and the Monday after was Emancipation Day.
  assert.deepEqual(dues(2023), ['2023-04-18', '2023-06-15', '2023-09-15', '2024-01-16'])
  // 2024: June 15 was a Saturday, September 15 a Sunday.
  assert.deepEqual(dues(2024), ['2024-04-15', '2024-06-17', '2024-09-16', '2025-01-15'])
  // 2025: June 15 was a Sunday.
  assert.deepEqual(dues(2025), ['2025-04-15', '2025-06-16', '2025-09-15', '2026-01-15'])
  assert.deepEqual(dues(2026), ['2026-04-15', '2026-06-15', '2026-09-15', '2027-01-15'])
})

test('a January 15 that falls on a weekend, then on a holiday, moves past both', () => {
  // January 15, 2028 is a Saturday; the Monday after, the 17th, is Martin Luther King Jr. Day.
  assert.equal(dues(2027)[3], '2028-01-18')
})

test('a business day stays where it is; a weekend moves to Monday', () => {
  assert.equal(nextBusinessDay('2026-06-15'), '2026-06-15') // Monday
  assert.equal(nextBusinessDay('2026-06-13'), '2026-06-15') // Saturday
  assert.equal(nextBusinessDay('2026-06-14'), '2026-06-15') // Sunday
})

test('holidays are the observed days: a Saturday holiday is taken on the Friday', () => {
  assert.ok(
    holidaysOf(2026).has('2026-07-03'),
    'July 4, 2026 is a Saturday, observed Friday the 3rd',
  )
  assert.ok(holidaysOf(2027).has('2027-07-05'), 'July 4, 2027 is a Sunday, observed Monday the 5th')
  assert.ok(holidaysOf(2026).has('2026-01-19'), 'Martin Luther King Jr. Day, the third Monday')
  assert.ok(holidaysOf(2026).has('2026-11-26'), 'Thanksgiving, the fourth Thursday')
})

const pay = (date, amount, year = 2026) => ({ fields: { date, amount, year } })
const status = (args) =>
  installmentStatus({ today: '2027-02-01', year: 2026, payments: [], taxYear: null, ...args })

test('with nothing to work from, only the payments are shown', () => {
  const s = status({ payments: [pay('2026-04-10', 1000)] })
  assert.equal(s.basis, 'none')
  assert.equal(s.requiredAnnualCents, null)
  assert.equal(s.paidCents, 100000)
  assert.ok(s.installments.every((i) => i.requiredCents === null && i.shortCents === null))
})

test('last year’s tax is the safe harbor: a fourth of it by each date, cumulatively', () => {
  const s = status({ taxYear: { fields: { priorTax: 8000 } } })
  assert.equal(s.basis, 'prior')
  assert.equal(s.requiredAnnualCents, 800000)
  assert.deepEqual(
    s.installments.map((i) => i.requiredCents),
    [200000, 400000, 600000, 800000],
  )
})

test('110% applies when last year’s income was over the limit', () => {
  const s = status({ taxYear: { fields: { priorTax: 8000, priorAgiOver: 'Yes' } } })
  assert.equal(s.requiredAnnualCents, 880000)
})

test('payments made by each due date count; a late one is short for the period it missed', () => {
  const s = status({
    taxYear: { fields: { priorTax: 8000 } },
    payments: [
      pay('2026-04-14', 2000),
      pay('2026-06-20', 2000),
      pay('2026-09-15', 2000),
      pay('2027-01-15', 2000),
    ],
  })
  // June's 2,000 came after June 15 (a Monday), so by then only 2,000 of the 4,000 due had been paid
  // — but it counts toward September's, which is back to being met.
  assert.deepEqual(
    s.installments.map((i) => i.shortCents),
    [0, 200000, 0, 0],
  )
  assert.deepEqual(
    s.installments.map((i) => i.state),
    ['met', 'short', 'met', 'met'],
  )
})

test('paying ahead covers the dates after', () => {
  const s = status({ taxYear: { fields: { priorTax: 8000 } }, payments: [pay('2026-04-01', 8000)] })
  assert.ok(s.installments.every((i) => i.shortCents === 0 && i.state === 'met'))
})

test('this year’s expected tax gives the 90% figure, and with both the smaller of the two applies', () => {
  assert.equal(status({ taxYear: { fields: { expectedTax: 10000 } } }).requiredAnnualCents, 900000)
  const both = status({ taxYear: { fields: { priorTax: 8000, expectedTax: 10000 } } })
  assert.equal(both.basis, 'smaller')
  assert.equal(both.requiredAnnualCents, 800000, '100% of 8,000 is less than 90% of 10,000')
  const lower = status({ taxYear: { fields: { priorTax: 8000, expectedTax: 5000 } } })
  assert.equal(lower.requiredAnnualCents, 450000, '90% of 5,000 is less than 100% of 8,000')
})

test('no tax last year means nothing is required', () => {
  const s = status({ taxYear: { fields: { priorNoTax: 'Yes', priorTax: 8000 } } })
  assert.equal(s.basis, 'no-prior-tax')
  assert.ok(s.installments.every((i) => i.requiredCents === 0 && i.state === 'met'))
})

test('withholding counts as paid in equal fourths on each due date', () => {
  const s = status({ taxYear: { fields: { priorTax: 8000, withholding: 8000 } } })
  assert.deepEqual(
    s.installments.map((i) => i.shortCents),
    [0, 0, 0, 0],
  )
  assert.equal(s.paidCents, 800000)
})

test('a date that has not come is upcoming, not short', () => {
  const s = installmentStatus({
    year: 2026,
    payments: [],
    taxYear: { fields: { priorTax: 8000 } },
    today: '2026-05-01',
  })
  assert.deepEqual(
    s.installments.map((i) => i.state),
    ['short', 'upcoming', 'upcoming', 'upcoming'],
  )
})

test('only the year’s own payments count', () => {
  const s = status({ payments: [pay('2026-04-10', 1000, 2025), pay('2026-04-10', 500, 2026)] })
  assert.equal(s.paidCents, 50000)
})

test('payments are real cents, not floating-point crumbs', () => {
  const s = status({ payments: [pay('2026-04-10', 0.1), pay('2026-04-10', 0.2)] })
  assert.equal(s.paidCents, 30)
})

// --- the records --------------------------------------------------------------------------

const payFields = {
  date: '2026-04-14',
  amount: 1234.5,
  year: 2026,
  method: 'IRS Direct Pay',
  confirmation: '=A1',
  notes: '7-11',
}
const readBack = (row) =>
  row.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c))

test('a payment round-trips through a row, with text kept as typed', () => {
  const row = buildTaxPaymentRow(payFields, 'a1b2c3d4', 't')
  assert.equal(row.length, TAX_PAYMENT_HEADERS.length)
  assert.equal(row[1], 1234.5, 'a number')
  assert.equal(row[4], "'=A1", 'a confirmation that looks like a formula is text')
  const back = parseTaxPaymentRow(readBack(row), 3)
  assert.equal(back.id, 'a1b2c3d4')
  assert.deepEqual(back.fields, payFields)
})

test('what cannot be saved as a payment is said', () => {
  const today = '2026-11-17'
  assert.deepEqual(taxPaymentProblems(payFields, today), [])
  assert.equal(taxPaymentProblems({ ...payFields, amount: 0 }, today).length, 1)
  assert.match(taxPaymentProblems({ ...payFields, date: '2027-01-01' }, today)[0], /future/)
  assert.equal(taxPaymentProblems({ ...payFields, date: '' }, today).length, 1)
  assert.equal(taxPaymentProblems({ ...payFields, year: '' }, today).length, 1)
})

test('two payments are the same when they say the same thing', () => {
  assert.ok(sameTaxPaymentFields(payFields, { ...payFields, amount: '1234.50' }))
  assert.ok(!sameTaxPaymentFields(payFields, { ...payFields, amount: 1234 }))
  assert.ok(!sameTaxPaymentFields(payFields, { ...payFields, method: 'EFTPS' }))
})

const yearFields = {
  year: 2026,
  priorTax: 8000,
  priorAgiOver: 'No',
  priorNoTax: 'No',
  expectedTax: '',
  withholding: 1200,
  notes: '',
}

test('the year’s details round-trip, an empty figure staying empty', () => {
  const row = buildTaxYearRow(yearFields, 'a1b2c3d4', 't')
  assert.equal(row.length, TAX_YEAR_HEADERS.length)
  const back = parseTaxYearRow(readBack(row), 2)
  assert.deepEqual(back.fields, yearFields)
  assert.equal(back.fields.expectedTax, '', 'not zero')
})

test('a prior-year tax of zero is a figure, not an empty one', () => {
  const back = parseTaxYearRow(
    readBack(buildTaxYearRow({ ...yearFields, priorTax: 0 }, 'a1b2c3d4', 't')),
    2,
  )
  assert.equal(back.fields.priorTax, 0)
  assert.ok(sameTaxYearFields({ ...yearFields, priorTax: 0 }, { ...yearFields, priorTax: '0.0' }))
  assert.ok(!sameTaxYearFields({ ...yearFields, priorTax: 0 }, { ...yearFields, priorTax: '' }))
})

test('what cannot be saved as the year’s details is said', () => {
  assert.deepEqual(taxYearProblems(yearFields), [])
  assert.equal(taxYearProblems({ ...yearFields, year: '' }).length, 1)
  assert.match(taxYearProblems({ ...yearFields, priorTax: -5 })[0], /negative/)
})
