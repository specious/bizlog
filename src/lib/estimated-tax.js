import { TAX_PAYMENT_HEADERS, TAX_YEAR_HEADERS } from './record-headers.js'
import { entryCellText, textCell } from './entry-format.js'
import { RULES } from './rules.js'

//
// Estimated tax payments made, and whether they add up to what avoids the
// underpayment penalty. Pure, so it's tested.
//
// Nothing is withheld from self-employment income, so a sole proprietor pays as
// they go, in four installments. A penalty can apply when what's been paid by an
// installment's due date is less than that installment's share of the *required
// annual payment* — the smaller of
//   - 90% of this year's tax, and
//   - 100% of last year's tax (110% if last year's adjusted gross income was over
//     $150,000, or $75,000 if married filing separately),
// the second counting only if last year's return covered all twelve months.
// Each required installment is a fourth of that. A payment made after an
// installment's due date goes to the earliest installment still unpaid; so the
// test at each due date is whether the cumulative payments so far reach the
// cumulative installments so far. There's no penalty at all if last year's tax was
// zero (as a citizen or resident for the whole year, over a twelve-month year), or
// if the tax still owed after withholding is under $1,000. A prior-year overpayment
// applied to this year counts as paid on April 15 (or when it was paid, if later).
// (Form 2210 and its instructions; Publication 505; IRS "Estimated tax".)
//
// Bizlog never knows this year's actual tax, so it can only work from what the
// person tells it: last year's tax (the safe harbor) and, optionally, what they
// expect to owe this year. It shows where the cumulative payments stand against
// the installments; it doesn't say a penalty is or isn't owed.
//

// --- The records ------------------------------------------------------------------

export const PAYMENT_METHODS = [
  'IRS Direct Pay',
  'EFTPS',
  'Card or payment processor',
  'Check or money order',
  'Prior-year overpayment applied',
]
export const OVERPAYMENT_METHOD = 'Prior-year overpayment applied'

const text = (v) => String(v ?? '').trim()
const blank = (v) => v === '' || v === undefined || v === null || text(v) === ''
const numberOrBlank = (v) => {
  if (blank(v)) return ''
  const n = Number(v)
  return Number.isFinite(n) ? n : ''
}
const cents = (dollars) => Math.round((Number(dollars) || 0) * 100)

const idx = (headers, name) => headers.indexOf(name)

// -- payments ----------------------------------------------------------------------

const PAY = Object.fromEntries(
  Object.entries({
    date: 'Date Paid',
    amount: 'Amount',
    year: 'Tax Year',
    method: 'Method',
    confirmation: 'Confirmation',
    notes: 'Notes',
    loggedAt: 'Logged At',
    entryId: 'Entry ID',
    editedAt: 'Edited At',
  }).map(([k, h]) => [k, idx(TAX_PAYMENT_HEADERS, h)]),
)
export const TAX_PAYMENT_COLUMNS = TAX_PAYMENT_HEADERS.length
export const TAX_PAYMENT_ID_COLUMN = PAY.entryId

export function buildTaxPaymentRow(fields, entryId, loggedAt, editedAt = '') {
  const row = new Array(TAX_PAYMENT_COLUMNS).fill('')
  row[PAY.date] = `'${fields.date}`
  row[PAY.amount] = Math.round((Number(fields.amount) || 0) * 100) / 100
  row[PAY.year] = Number(fields.year)
  row[PAY.method] = textCell(fields.method)
  row[PAY.confirmation] = textCell(fields.confirmation)
  row[PAY.notes] = textCell(fields.notes)
  row[PAY.loggedAt] = `'${loggedAt}`
  row[PAY.entryId] = entryCellText(entryId)
  row[PAY.editedAt] = editedAt ? `'${editedAt}` : ''
  return row
}

export function parseTaxPaymentRow(row, rowNumber) {
  const m = [...row]
  while (m.length < TAX_PAYMENT_COLUMNS) m.push('')
  return {
    rowNumber,
    id: blank(m[PAY.entryId]) ? null : String(m[PAY.entryId]),
    loggedAt: text(m[PAY.loggedAt]),
    editedAt: text(m[PAY.editedAt]),
    fields: {
      date: text(m[PAY.date]),
      amount: Number(m[PAY.amount]) || 0,
      year: Number(m[PAY.year]) || 0,
      method: text(m[PAY.method]),
      confirmation: text(m[PAY.confirmation]),
      notes: text(m[PAY.notes]),
    },
  }
}

export function sameTaxPaymentFields(a, b) {
  return (
    Number(a?.amount) === Number(b?.amount) &&
    Number(a?.year) === Number(b?.year) &&
    ['date', 'method', 'confirmation', 'notes'].every((k) => text(a?.[k]) === text(b?.[k]))
  )
}

// What can't be saved, as sentences. `today` is an ISO date.
export function taxPaymentProblems(fields, today) {
  const problems = []
  if (!(Number(fields.amount) > 0)) problems.push('Enter the amount you paid.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(fields.date))) problems.push('Pick the date you paid.')
  else if (fields.date > today) problems.push('The date paid can’t be in the future.')
  const year = Number(fields.year)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) problems.push('Pick the tax year.')
  return problems
}

// -- the year's details ---------------------------------------------------------------

const TY = Object.fromEntries(
  Object.entries({
    year: 'Tax Year',
    priorTax: 'Prior-Year Tax',
    priorAgiOver: 'Prior-Year AGI Over Limit',
    priorNoTax: 'Prior-Year Had No Tax',
    expectedTax: 'Expected Tax This Year',
    withholding: 'Withholding This Year',
    notes: 'Notes',
    loggedAt: 'Logged At',
    entryId: 'Entry ID',
    editedAt: 'Edited At',
  }).map(([k, h]) => [k, idx(TAX_YEAR_HEADERS, h)]),
)
export const TAX_YEAR_COLUMNS = TAX_YEAR_HEADERS.length
export const TAX_YEAR_ID_COLUMN = TY.entryId

export function buildTaxYearRow(fields, entryId, loggedAt, editedAt = '') {
  const row = new Array(TAX_YEAR_COLUMNS).fill('')
  row[TY.year] = Number(fields.year)
  row[TY.priorTax] = numberOrBlank(fields.priorTax)
  row[TY.priorAgiOver] = fields.priorAgiOver || ''
  row[TY.priorNoTax] = fields.priorNoTax || ''
  row[TY.expectedTax] = numberOrBlank(fields.expectedTax)
  row[TY.withholding] = numberOrBlank(fields.withholding)
  row[TY.notes] = textCell(fields.notes)
  row[TY.loggedAt] = `'${loggedAt}`
  row[TY.entryId] = entryCellText(entryId)
  row[TY.editedAt] = editedAt ? `'${editedAt}` : ''
  return row
}

export function parseTaxYearRow(row, rowNumber) {
  const m = [...row]
  while (m.length < TAX_YEAR_COLUMNS) m.push('')
  return {
    rowNumber,
    id: blank(m[TY.entryId]) ? null : String(m[TY.entryId]),
    loggedAt: text(m[TY.loggedAt]),
    editedAt: text(m[TY.editedAt]),
    fields: {
      year: Number(m[TY.year]) || 0,
      priorTax: numberOrBlank(m[TY.priorTax]),
      priorAgiOver: text(m[TY.priorAgiOver]),
      priorNoTax: text(m[TY.priorNoTax]),
      expectedTax: numberOrBlank(m[TY.expectedTax]),
      withholding: numberOrBlank(m[TY.withholding]),
      notes: text(m[TY.notes]),
    },
  }
}

export function sameTaxYearFields(a, b) {
  const same = (x, y) => (blank(x) || blank(y) ? blank(x) && blank(y) : Number(x) === Number(y))
  return (
    Number(a?.year) === Number(b?.year) &&
    ['priorTax', 'expectedTax', 'withholding'].every((k) => same(a?.[k], b?.[k])) &&
    ['priorAgiOver', 'priorNoTax', 'notes'].every((k) => text(a?.[k]) === text(b?.[k]))
  )
}

export function taxYearProblems(fields) {
  const problems = []
  const year = Number(fields.year)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) problems.push('Pick the tax year.')
  for (const [key, label] of [
    ['priorTax', 'Last year’s tax'],
    ['expectedTax', 'Expected tax'],
    ['withholding', 'Withholding'],
  ]) {
    const n = numberOrBlank(fields[key])
    if (n !== '' && n < 0) problems.push(`${label} can’t be negative.`)
  }
  return problems
}

// --- Due dates ------------------------------------------------------------------------

// The nth weekday (1 = Monday … 7 = Sunday, as ISO) of a month, 1-based n; n = -1 for the last.
function nthWeekday(year, month, isoWeekday, n) {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const hits = []
  for (let d = 1; d <= days; d++) {
    const w = new Date(Date.UTC(year, month - 1, d)).getUTCDay() || 7
    if (w === isoWeekday) hits.push(d)
  }
  return n === -1 ? hits.at(-1) : hits[n - 1]
}

const iso = (year, month, day) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
const dayOfWeek = (isoDate) => new Date(`${isoDate}T00:00:00Z`).getUTCDay() || 7

// A holiday that falls on a Saturday is observed the Friday before, one on a
// Sunday the Monday after.
function observed(year, month, day) {
  const w = dayOfWeek(iso(year, month, day))
  const date = new Date(Date.UTC(year, month - 1, day + (w === 6 ? -1 : w === 7 ? 1 : 0)))
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

//
// The days federal offices are closed in `year`, as ISO dates — plus Emancipation
// Day (April 16), a holiday in the District of Columbia, which the IRS observes
// for filing deadlines. Observed dates, not the calendar ones.
//
export function holidaysOf(year) {
  return new Set([
    observed(year, 1, 1),
    iso(year, 1, nthWeekday(year, 1, 1, 3)), // Martin Luther King Jr. Day
    iso(year, 2, nthWeekday(year, 2, 1, 3)), // Washington's Birthday
    observed(year, 4, 16), // Emancipation Day
    iso(year, 5, nthWeekday(year, 5, 1, -1)), // Memorial Day
    observed(year, 6, 19), // Juneteenth
    observed(year, 7, 4),
    iso(year, 9, nthWeekday(year, 9, 1, 1)), // Labor Day
    iso(year, 10, nthWeekday(year, 10, 1, 2)), // Columbus Day
    observed(year, 11, 11),
    iso(year, 11, nthWeekday(year, 11, 4, 4)), // Thanksgiving
    observed(year, 12, 25),
  ])
}

// The date itself, or the next day that isn't a weekend or a holiday.
export function nextBusinessDay(isoDate) {
  let [y, m, d] = isoDate.split('-').map(Number)
  for (;;) {
    const here = iso(y, m, d)
    const holidays = new Set([...holidaysOf(y), ...holidaysOf(y + 1), ...holidaysOf(y - 1)])
    if (dayOfWeek(here) < 6 && !holidays.has(here)) return here
    const next = new Date(Date.UTC(y, m - 1, d + 1))
    y = next.getUTCFullYear()
    m = next.getUTCMonth() + 1
    d = next.getUTCDate()
  }
}

// The four installment due dates for a tax year, adjusted for weekends and
// holidays: April 15, June 15, September 15 of the year, and January 15 after.
export function installmentDates(year) {
  const y = Number(year)
  return [
    { n: 1, label: 'April', calendar: iso(y, 4, 15) },
    { n: 2, label: 'June', calendar: iso(y, 6, 15) },
    { n: 3, label: 'September', calendar: iso(y, 9, 15) },
    { n: 4, label: 'January', calendar: iso(y + 1, 1, 15) },
  ].map((i) => ({ ...i, due: nextBusinessDay(i.calendar) }))
}

// --- Where the payments stand -----------------------------------------------------------

//
// How the year's payments compare with the installments, as
//   {
//     basis       'none' | 'prior' | 'current' | 'smaller' | 'no-prior-tax'
//     requiredAnnualCents   null when there's nothing to work from
//     paidCents             everything paid for the year (plus withholding)
//     installments: [{ n, label, calendar, due, requiredCents, paidCents,
//                      shortCents, state: 'met' | 'short' | 'upcoming' }]
//   }
// `payments` are records ({ fields: { date, amount, year } }); only those for
// `year` count. `taxYear` is the year's details record ({ fields }) or null.
// `today` is an ISO date: an installment whose due date hasn't come is
// 'upcoming', never 'short', whatever's been paid.
//
export function installmentStatus({ year, payments, taxYear, today }) {
  const f = taxYear?.fields ?? {}
  const mine = payments.filter((p) => Number(p.fields.year) === Number(year))
  const withholdingCents = cents(f.withholding)
  const paidCents =
    mine.reduce((sum, p) => sum + cents(p.fields.amount), 0) + (withholdingCents || 0)

  const priorTax = numberOrBlank(f.priorTax)
  const expected = numberOrBlank(f.expectedTax)
  const factor =
    f.priorAgiOver === 'Yes' ? RULES.priorYearHighIncomePercent.value : RULES.priorYearPercent.value
  const priorCents = priorTax === '' ? null : Math.round((cents(priorTax) * factor) / 100)
  const currentCents =
    expected === '' ? null : Math.round((cents(expected) * RULES.currentYearPercent.value) / 100)

  let basis = 'none'
  let requiredAnnualCents = null
  if (f.priorNoTax === 'Yes') {
    basis = 'no-prior-tax'
    requiredAnnualCents = 0
  } else if (priorCents !== null && currentCents !== null) {
    basis = 'smaller'
    requiredAnnualCents = Math.min(priorCents, currentCents)
  } else if (priorCents !== null) {
    basis = 'prior'
    requiredAnnualCents = priorCents
  } else if (currentCents !== null) {
    basis = 'current'
    requiredAnnualCents = currentCents
  }

  const installments = installmentDates(year).map((i) => {
    const requiredCents =
      requiredAnnualCents === null ? null : Math.round((requiredAnnualCents * i.n) / 4)
    const paidByCents =
      mine
        .filter((p) => p.fields.date && p.fields.date <= i.due)
        .reduce((sum, p) => sum + cents(p.fields.amount), 0) +
      // Withholding counts as paid in equal fourths on each due date.
      Math.round((withholdingCents * i.n) / 4)
    const shortCents = requiredCents === null ? null : Math.max(0, requiredCents - paidByCents)
    const state = i.due >= today ? 'upcoming' : shortCents ? 'short' : 'met'
    return { ...i, requiredCents, paidCents: paidByCents, shortCents, state }
  })

  return { basis, requiredAnnualCents, paidCents, installments }
}

export { TAX_PAYMENT_HEADERS, TAX_YEAR_HEADERS }
