import { HOME_OFFICE_HEADERS } from './record-headers.js'
import { entryCellText, textCell } from './entry-format.js'
import { assetDeduction } from './depreciation.js'
import { RULES } from './rules.js'

//
// The deduction for the part of a home used for the business, worked out two ways
// (Publication 587; the Schedule C instructions for line 30). Pure, so it's tested.
//
// The space has to be used regularly and exclusively for the business — and be the
// principal place of business, or where clients are met, or a separate structure —
// for either method.
//
//   Simplified: $5 for each square foot of the space, up to 300 square feet (so at
//     most $1,500). There's no depreciation and no carryover. The deduction can't
//     be more than the gross income from the business use of the home, less the
//     business's other expenses. (Schedule C instructions, Simplified Method
//     Worksheet: line 5 is the smaller of line 1 and the income limit.)
//   Regular (Form 8829): the business percentage — the space's share of the home's
//     area — of the year's home expenses (mortgage interest, real estate taxes,
//     insurance, rent, repairs, utilities, other) and of the home's depreciation,
//     which is that of nonresidential real property over 39 years, mid-month, on the
//     building's cost without the land. Limited the same way by the business's
//     income, with the excess carried to the next year.
//
// A method is chosen each year. What's done here: both methods, the income limit
// (against the profit before the home office, which is what the caller passes),
// and the carryover shown but not tracked. Not done: expenses for the office alone
// (direct expenses), day-care use, or a home with more than one business using it.
//

export const SIMPLIFIED = 'Simplified'
export const REGULAR = 'Regular'
export const EXPENSE_KEYS = [
  ['mortgageInterest', 'Mortgage Interest'],
  ['realEstateTaxes', 'Real Estate Taxes'],
  ['insurance', 'Insurance'],
  ['rent', 'Rent'],
  ['repairs', 'Repairs'],
  ['utilities', 'Utilities'],
  ['otherExpenses', 'Other Expenses'],
]

const COL = Object.fromEntries(
  Object.entries({
    year: 'Tax Year',
    method: 'Method',
    officeSqFt: 'Office Square Feet',
    homeSqFt: 'Home Square Feet',
    months: 'Months Used',
    mortgageInterest: 'Mortgage Interest',
    realEstateTaxes: 'Real Estate Taxes',
    insurance: 'Insurance',
    rent: 'Rent',
    repairs: 'Repairs',
    utilities: 'Utilities',
    otherExpenses: 'Other Expenses',
    homeBasis: 'Home Cost Without Land',
    firstUsed: 'First Used For Business',
    carryover: 'Carryover From Last Year',
    notes: 'Notes',
    loggedAt: 'Logged At',
    entryId: 'Entry ID',
    editedAt: 'Edited At',
  }).map(([k, h]) => [k, HOME_OFFICE_HEADERS.indexOf(h)]),
)
export const HOME_OFFICE_COLUMNS = HOME_OFFICE_HEADERS.length
export const HOME_OFFICE_ID_COLUMN = COL.entryId

const text = (v) => String(v ?? '').trim()
const blank = (v) => v === '' || v === undefined || v === null || text(v) === ''
const numberOrBlank = (v) => {
  if (blank(v)) return ''
  const n = Number(v)
  return Number.isFinite(n) ? n : ''
}
const NUMBERS = [
  'officeSqFt',
  'homeSqFt',
  'months',
  ...EXPENSE_KEYS.map(([k]) => k),
  'homeBasis',
  'carryover',
]

export function buildHomeOfficeRow(fields, entryId, loggedAt, editedAt = '') {
  const row = new Array(HOME_OFFICE_COLUMNS).fill('')
  row[COL.year] = Number(fields.year)
  row[COL.method] = textCell(fields.method)
  for (const k of NUMBERS) row[COL[k]] = numberOrBlank(fields[k])
  row[COL.firstUsed] = text(fields.firstUsed) ? `'${text(fields.firstUsed)}` : ''
  row[COL.notes] = textCell(text(fields.notes))
  row[COL.loggedAt] = `'${loggedAt}`
  row[COL.entryId] = entryCellText(entryId)
  row[COL.editedAt] = editedAt ? `'${editedAt}` : ''
  return row
}

export function parseHomeOfficeRow(row, rowNumber) {
  const m = [...row]
  while (m.length < HOME_OFFICE_COLUMNS) m.push('')
  const fields = {
    year: Number(m[COL.year]) || 0,
    method: text(m[COL.method]),
    firstUsed: text(m[COL.firstUsed]),
    notes: text(m[COL.notes]),
  }
  for (const k of NUMBERS) fields[k] = numberOrBlank(m[COL[k]])
  return {
    rowNumber,
    id: blank(m[COL.entryId]) ? null : String(m[COL.entryId]),
    loggedAt: text(m[COL.loggedAt]),
    editedAt: text(m[COL.editedAt]),
    fields,
  }
}

export function sameHomeOfficeFields(a, b) {
  const num = (x, y) => (blank(x) || blank(y) ? blank(x) && blank(y) : Number(x) === Number(y))
  return (
    Number(a?.year) === Number(b?.year) &&
    NUMBERS.every((k) => num(a?.[k], b?.[k])) &&
    ['method', 'firstUsed', 'notes'].every((k) => text(a?.[k]) === text(b?.[k]))
  )
}

// What can't be saved, as sentences.
export function homeOfficeProblems(f, today) {
  const problems = []
  const year = Number(f.year)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) problems.push('Pick the year.')
  if (![SIMPLIFIED, REGULAR].includes(f.method)) problems.push('Pick a method.')
  const office = numberOrBlank(f.officeSqFt)
  if (!(office > 0)) problems.push('Enter the size of the space you use, in square feet.')
  if (f.method === REGULAR) {
    const home = numberOrBlank(f.homeSqFt)
    if (!(home > 0)) problems.push('Enter the size of the whole home, in square feet.')
    else if (office > home) problems.push('The space can’t be bigger than the home.')
    const months = numberOrBlank(f.months)
    if (months !== '' && (months < 1 || months > 12)) problems.push('Months used is from 1 to 12.')
    for (const k of [...EXPENSE_KEYS.map(([key]) => key), 'homeBasis', 'carryover']) {
      const n = numberOrBlank(f[k])
      if (n !== '' && n < 0) problems.push('Amounts can’t be negative.')
    }
    if (text(f.firstUsed) && f.firstUsed > today)
      problems.push('The date first used can’t be in the future.')
    if (numberOrBlank(f.homeBasis) > 0 && !text(f.firstUsed)) {
      problems.push('Enter the date you first used the space for business, for depreciation.')
    }
  }
  return problems
}

// --- the deduction -------------------------------------------------------------------------

const cents = (dollars) => Math.round((Number(dollars) || 0) * 100)

//
// What the home office deducts in `year`, as
//   { method, businessPercent, rawCents, allowedCents, carryoverCents, limited,
//     expenseCents, depreciationCents, notes }
// `profitCents` is the business's profit for the year before the home office —
// the limit on the deduction. `fields` are the year's record.
//
export function homeOfficeDeduction(fields, year, profitCents) {
  const out = {
    method: fields.method,
    businessPercent: null,
    rawCents: 0,
    allowedCents: 0,
    carryoverCents: 0,
    limited: false,
    expenseCents: 0,
    depreciationCents: 0,
    notes: [],
  }
  const limit = Math.max(0, profitCents)

  if (fields.method === SIMPLIFIED) {
    const square = Math.min(Number(fields.officeSqFt) || 0, 300)
    out.rawCents = Math.round(square * RULES.homeOfficeSimplifiedRateCents.value)
    out.allowedCents = Math.min(out.rawCents, limit)
    out.limited = out.allowedCents < out.rawCents
    if ((Number(fields.officeSqFt) || 0) > 300) {
      out.notes.push('Only 300 square feet count under the simplified method.')
    }
    if (out.limited) {
      out.notes.push(
        'Limited by the business’s profit; under the simplified method the rest isn’t carried forward.',
      )
    }
    return out
  }

  const office = Number(fields.officeSqFt) || 0
  const home = Number(fields.homeSqFt) || 0
  const percent = home > 0 ? Math.min(100, (office / home) * 100) : 0
  out.businessPercent = percent
  const months = fields.months === '' || fields.months == null ? 12 : Number(fields.months)
  const spent = EXPENSE_KEYS.reduce((sum, [k]) => sum + cents(fields[k]), 0)
  out.expenseCents = Math.round((spent * percent * months) / 1200)

  // The home's depreciation: the building's cost without the land, the business
  // percentage of it, as 39-year nonresidential real property from the month first
  // used for business.
  if (Number(fields.homeBasis) > 0 && fields.firstUsed) {
    const asset = {
      class: '39-year nonresidential real property',
      placed: fields.firstUsed,
      cost: fields.homeBasis,
      businessUse: percent,
      section179: '',
      specialAllowance: 'None',
      disposed: '',
    }
    out.depreciationCents = assetDeduction(asset, year, [asset]).totalCents
  }

  const carryover = cents(fields.carryover)
  out.rawCents = out.expenseCents + out.depreciationCents + carryover
  out.allowedCents = Math.min(out.rawCents, limit)
  out.carryoverCents = out.rawCents - out.allowedCents
  out.limited = out.carryoverCents > 0
  if (out.limited) {
    out.notes.push(
      'Limited by the business’s profit; the excess carries to next year (enter it there).',
    )
  }
  return out
}

export { HOME_OFFICE_HEADERS }
