//
// The IRS's thresholds and limits that Bizlog relies on, in one place, each with
// where it comes from and when somebody last checked it against that source.
// Pure, so it's tested.
//
// These numbers are the ones that quietly go out of date: the IRS reissues its
// publications every year and adjusts figures for inflation, and a hint that says
// "$75" long after it's "$100" is worse than no hint. So none is written inline
// where it's used; the code and the text people read take them from here, and
// `scripts/check-rules.js` (run yearly by a scheduled workflow, which opens a
// single issue) lists any that haven't been re-verified within a year.
//
// To change one: check it against `source`, change `value`, set `verifiedOn` to
// today, and note it in docs/irs-rules.md. To confirm one still stands, set
// `verifiedOn` to today.
//
// Money is in cents. A rule that depends on the year is a function of it.
//

const P463 = 'https://www.irs.gov/publications/p463'
const TANGIBLE =
  'https://www.irs.gov/businesses/small-businesses-self-employed/tangible-property-final-regulations'
const FORM_1099 =
  'https://www.irs.gov/businesses/small-businesses-self-employed/am-i-required-to-file-a-form-1099-or-other-information-return'
const ESTIMATED = 'https://www.irs.gov/faqs/estimated-tax'
const HOME_OFFICE =
  'https://www.irs.gov/businesses/small-businesses-self-employed/simplified-option-for-home-office-deduction'

const rule = (what, value, source, verifiedOn) => ({ what, value, source, verifiedOn })

export const RULES = {
  receiptThresholdCents: rule(
    'A receipt is required for any expense of at least this much (lodging, at any amount)',
    7500,
    P463,
    '2026-11-12',
  ),
  mealsDeductiblePercent: rule(
    'The share of a business meal that is deductible',
    50,
    P463,
    '2026-11-12',
  ),
  giftLimitCents: rule(
    'The most that can be deducted for business gifts to one person in a year',
    2500,
    P463,
    '2026-11-13',
  ),
  deMinimisSafeHarborCents: rule(
    'Purchases up to this much per item or invoice can be deducted outright (de minimis safe harbor, no audited financial statement)',
    250000,
    TANGIBLE,
    '2026-11-13',
  ),
  contractorThresholdFrom2026Cents: rule(
    'Payments to one contractor at which Form 1099-NEC is required, for payments made after 31 December 2025',
    200000,
    FORM_1099,
    '2026-11-13',
  ),
  contractorThresholdBefore2026Cents: rule(
    'The same, for payments made before 2026',
    60000,
    FORM_1099,
    '2026-11-13',
  ),
  selfEmploymentTaxThresholdCents: rule(
    'Net self-employment earnings at which self-employment tax generally applies',
    40000,
    'https://www.irs.gov/businesses/small-businesses-self-employed/manage-taxes-for-your-gig-work',
    '2026-11-13',
  ),
  estimatedTaxThresholdCents: rule(
    'Tax you expect to owe for the year at which estimated payments are generally required',
    100000,
    ESTIMATED,
    '2026-11-13',
  ),
  form1099KThresholdCents: rule(
    'Gross payments through a payment app or card processor above which a Form 1099-K is required (with the transaction count below)',
    2000000,
    'https://www.irs.gov/businesses/what-to-do-with-form-1099-k',
    '2026-11-17',
  ),
  form1099KTransactions: rule(
    'Number of transactions above which a Form 1099-K is required (with the amount above)',
    200,
    'https://www.irs.gov/businesses/what-to-do-with-form-1099-k',
    '2026-11-17',
  ),
  currentYearPercent: rule(
    'Share of this year’s tax that, paid in by the installment dates, avoids the underpayment penalty',
    90,
    'https://www.irs.gov/instructions/i2210',
    '2026-11-17',
  ),
  priorYearPercent: rule(
    'Share of last year’s tax that does the same (when last year’s return covered twelve months)',
    100,
    'https://www.irs.gov/instructions/i2210',
    '2026-11-17',
  ),
  priorYearHighIncomePercent: rule(
    'The same share when last year’s adjusted gross income was over the limit below',
    110,
    'https://www.irs.gov/instructions/i2210',
    '2026-11-17',
  ),
  priorYearAgiLimitCents: rule(
    'Last year’s adjusted gross income above which the higher prior-year share applies',
    15000000,
    'https://www.irs.gov/instructions/i2210',
    '2026-11-17',
  ),
  priorYearAgiLimitSeparateCents: rule(
    'The same limit for someone married filing separately',
    7500000,
    'https://www.irs.gov/instructions/i2210',
    '2026-11-17',
  ),
  section179Limit2025Cents: rule(
    'The most that can be expensed under section 179 for property placed in service in 2025',
    250000000,
    'https://www.irs.gov/instructions/i4562',
    '2026-11-17',
  ),
  section179Threshold2025Cents: rule(
    'Section 179 property placed in service in 2025 above this much reduces the 2025 limit dollar for dollar',
    400000000,
    'https://www.irs.gov/instructions/i4562',
    '2026-11-17',
  ),
  section179Limit2026Cents: rule(
    'The most that can be expensed under section 179 for property placed in service in 2026',
    256000000,
    'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf',
    '2026-11-17',
  ),
  section179Threshold2026Cents: rule(
    'Section 179 property placed in service in 2026 above this much reduces the 2026 limit dollar for dollar',
    409000000,
    'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf',
    '2026-11-17',
  ),
  specialAllowanceNewPercent: rule(
    'Special (bonus) depreciation for qualified property acquired and placed in service after 19 January 2025',
    100,
    'https://www.irs.gov/instructions/i4562',
    '2026-11-17',
  ),
  specialAllowanceEarlierPercent: rule(
    'Special depreciation for qualified property acquired before 20 January 2025 and placed in service in 2025',
    40,
    'https://www.irs.gov/instructions/i4562',
    '2026-11-17',
  ),
  midQuarterThresholdPercent: rule(
    'Share of the year’s depreciable basis placed in service in the last quarter above which the mid-quarter convention applies',
    40,
    'https://www.irs.gov/publications/p946',
    '2026-11-17',
  ),
  startupDeductionCents: rule(
    'Start-up costs that can be deducted outright in the first year (before the phase-out below)',
    500000,
    'https://www.irs.gov/publications/p535',
    '2026-11-17',
  ),
  startupPhaseOutCents: rule(
    'Start-up costs above this much reduce the outright deduction dollar for dollar',
    5000000,
    'https://www.irs.gov/publications/p535',
    '2026-11-17',
  ),
  amortizationMonths: rule(
    'Months over which start-up costs not deducted outright, and section 197 intangibles, are amortized',
    180,
    'https://www.irs.gov/publications/p535',
    '2026-11-17',
  ),
  recordsRetentionYears: rule(
    'Generally how long after filing to keep the records behind a return',
    3,
    'https://www.irs.gov/businesses/small-businesses-self-employed/how-long-should-i-keep-records',
    '2026-11-13',
  ),
  homeOfficeSimplifiedRateCents: rule(
    'Simplified home-office method: deduction per square foot',
    500,
    HOME_OFFICE,
    '2026-11-13',
  ),
  homeOfficeSimplifiedMaxSquareFeet: rule(
    'Simplified home-office method: the most square feet that count',
    300,
    HOME_OFFICE,
    '2026-11-13',
  ),
}

// Section 179's limit and the threshold above which it phases out, for a year, or
// null for one the table doesn't have (the engine says so rather than guess).
export function section179Limits(year) {
  const y = Number(year)
  if (y === 2025) {
    return {
      limitCents: RULES.section179Limit2025Cents.value,
      thresholdCents: RULES.section179Threshold2025Cents.value,
    }
  }
  if (y === 2026) {
    return {
      limitCents: RULES.section179Limit2026Cents.value,
      thresholdCents: RULES.section179Threshold2026Cents.value,
    }
  }
  return null
}

// What a contractor must be paid in a year for a 1099-NEC to be required.
export const contractorThresholdCents = (year) =>
  Number(year) >= 2026
    ? RULES.contractorThresholdFrom2026Cents.value
    : RULES.contractorThresholdBefore2026Cents.value

// "$2,500", "$75", "$1,000.50": whole dollars without cents.
export function usd(cents) {
  const dollars = cents / 100
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

const DAY_MS = 24 * 60 * 60 * 1000

// The rules not re-verified within `maxAgeDays` of `now`, oldest first, as
// [{ key, what, source, verifiedOn, ageDays }].
export function staleRules(now = new Date(), maxAgeDays = 365, rules = RULES) {
  return Object.entries(rules)
    .map(([key, r]) => ({
      key,
      what: r.what,
      source: r.source,
      verifiedOn: r.verifiedOn,
      ageDays: Math.floor((now - new Date(`${r.verifiedOn}T00:00:00Z`)) / DAY_MS),
    }))
    .filter((r) => !(r.ageDays <= maxAgeDays))
    .sort((a, b) => b.ageDays - a.ageDays)
}
