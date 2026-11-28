import {
  HALF_YEAR,
  MID_QUARTER,
  NONRESIDENTIAL_REAL_FIRST_YEAR,
  NONRESIDENTIAL_REAL_MIDDLE_YEAR,
} from './macrs-tables.js'
import { RULES, section179Limits } from './rules.js'

//
// Depreciation and amortization of what a business buys to keep, worked out the
// way the IRS's Form 4562 asks. Pure, so it's tested — against the worked examples
// in Publication 946, whose answers the tests check to the dollar.
//
// This is a WORKSHEET, for a preparer to check, not a tax return. It follows the
// publications for the common case — GDS depreciation of equipment and
// nonresidential real property, the section 179 election, the special (bonus)
// depreciation allowance, and amortization of start-up costs and section 197
// intangibles — and says so, in `notes`, wherever it can't or doesn't:
//   - vehicles (their own dollar limits; none if the standard mileage rate is used),
//     listed property, and property used 50% or less for business: not computed;
//   - the special allowance for property placed in service before 2025, or
//     acquired before 20 January 2025 but placed in service after 2025: not applied;
//   - the section 179 taxable-income limit and its carryover: flagged, not applied;
//   - the straight-line and alternative (ADS) methods, short tax years, a sale's
//     gain or loss: not done.
//
// What's done, from Publication 946 (2025) and the Instructions for Form 4562:
//   - Basis is the cost, less the part of it used for something other than the
//     business. Section 179 comes off it; then the special allowance; the rest is
//     depreciated by MACRS.
//   - MACRS: the percentage tables of Appendix A — half-year, or mid-quarter when
//     more than 40% of the year's depreciable basis (reduced by section 179, not by
//     the special allowance) was placed in service in the last quarter — and, for
//     nonresidential real property, mid-month over 39 years (Table A-7a).
//   - The year of a disposition: a fraction of that year's full amount — half for
//     half-year, by quarter for mid-quarter (12.5%, 37.5%, 62.5%, 87.5%), and
//     (months - 0.5) / 12 for mid-month — and nothing after. Property placed in
//     service and disposed of in the same year gets none.
//   - Amortization: start-up costs — up to $5,000 deducted the first year, less
//     what the total exceeds $50,000 by, the rest over 180 months from the month
//     the business began — and section 197 intangibles over 180 months from the
//     month acquired.
//

const MONTHS_PER_YEAR = 12

export const ASSET_CLASSES = [
  {
    id: '3-year property',
    kind: 'personal',
    years: 3,
    hint: 'Some tools and special-purpose equipment. Most business equipment is 5 or 7 years.',
  },
  {
    id: '5-year property',
    kind: 'personal',
    years: 5,
    hint: 'Computers and peripherals, copiers, and similar office machines.',
  },
  {
    id: '7-year property',
    kind: 'personal',
    years: 7,
    hint: 'Office furniture and fixtures, and equipment not listed under another class.',
  },
  {
    id: '10-year property',
    kind: 'personal',
    years: 10,
    hint: 'Certain vessels and tree-bearing property.',
  },
  {
    id: '15-year property',
    kind: 'personal',
    years: 15,
    hint: 'Land improvements such as fences, paving and landscaping.',
  },
  {
    id: '20-year property',
    kind: 'personal',
    years: 20,
    hint: 'Certain farm buildings and municipal sewers.',
  },
  {
    id: '39-year nonresidential real property',
    kind: 'real',
    years: 39,
    hint: 'A building used for business, or the business part of your home. Land isn’t depreciated.',
  },
  {
    id: 'Start-up costs',
    kind: 'startup',
    hint: 'What you spent getting the business started, before it opened for business.',
  },
  {
    id: 'Section 197 intangible',
    kind: 'intangible',
    hint: 'Goodwill, a trademark or a covenant not to compete that you bought, amortized over 15 years.',
  },
]

export const classOf = (id) => ASSET_CLASSES.find((c) => c.id === id) ?? null
export const isPersonal = (asset) => classOf(asset.class)?.kind === 'personal'
export const isReal = (asset) => classOf(asset.class)?.kind === 'real'
export const isAmortized = (asset) => ['startup', 'intangible'].includes(classOf(asset.class)?.kind)

export const SPECIAL_ALLOWANCE_FULL = 'Full'
export const SPECIAL_ALLOWANCE_NONE = 'None'
export const STARTUP_DEDUCT_NOW = 'Deduct now'
export const STARTUP_AMORTIZE_ALL = 'Amortize all'

// --- small helpers ---------------------------------------------------------------------

const cents = (dollars) => Math.round((Number(dollars) || 0) * 100)

// {year, month} of an ISO date, or null.
function dateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''))
  if (!m) return null
  const month = Number(m[2])
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null
}
const quarterOf = (month) => Math.ceil(month / 3)

const placed = (asset) => dateParts(asset.placed)
const disposed = (asset) => dateParts(asset.disposed)

// The cost, less the part of it used for something other than the business.
export function basisCents(asset) {
  const use =
    asset.businessUse === '' || asset.businessUse == null ? 100 : Number(asset.businessUse)
  const share = Math.min(100, Math.max(0, Number.isFinite(use) ? use : 100))
  return Math.round((cents(asset.cost) * share) / 100)
}

// The section 179 amount: only for property depreciated by MACRS as personal
// property, and never more than its basis.
export function section179Cents(asset) {
  if (!isPersonal(asset)) return 0
  return Math.min(Math.max(0, cents(asset.section179)), basisCents(asset))
}

//
// The special (bonus) depreciation percentage for an asset, and a note when it
// can't be applied. Qualified property is MACRS property with a recovery period
// of 20 years or less; not nonresidential real property.
//   - acquired and placed in service after 19 January 2025: 100% (it can be elected
//     out of, class by class);
//   - acquired before 20 January 2025 and placed in service in 2025: 40%;
//   - anything else: not applied, with a note.
//
const NEW_ALLOWANCE_FROM = '2025-01-20'
export function specialAllowance(asset) {
  if (!isPersonal(asset)) return { percent: 0, note: null }
  if (asset.specialAllowance === SPECIAL_ALLOWANCE_NONE) return { percent: 0, note: null }
  const inService = placed(asset)
  if (!inService) return { percent: 0, note: null }
  const acquired = asset.acquired || asset.placed
  if (asset.placed >= NEW_ALLOWANCE_FROM && acquired >= NEW_ALLOWANCE_FROM) {
    return { percent: RULES.specialAllowanceNewPercent.value, note: null }
  }
  if (inService.year === 2025 && acquired < NEW_ALLOWANCE_FROM) {
    return { percent: RULES.specialAllowanceEarlierPercent.value, note: null }
  }
  return {
    percent: 0,
    note: 'The special depreciation allowance for property placed in service on these dates isn’t applied here; ask your preparer whether it applies.',
  }
}

// --- which convention -------------------------------------------------------------------

//
// Whether the mid-quarter convention applies to the personal property placed in
// service in `year`: more than 40% of its depreciable basis — after section 179,
// before any special allowance — placed in service in the last three months.
// Real property, amortized costs, and property placed in service and disposed of
// in the same year aren't counted.
//
export function usesMidQuarter(assets, year) {
  let total = 0
  let lastQuarter = 0
  for (const a of assets) {
    const p = placed(a)
    if (!isPersonal(a) || !p || p.year !== year) continue
    if (disposed(a)?.year === year) continue
    const basis = basisCents(a) - section179Cents(a)
    total += basis
    if (quarterOf(p.month) === 4) lastQuarter += basis
  }
  return total > 0 && lastQuarter * 100 > total * RULES.midQuarterThresholdPercent.value
}

// --- MACRS ---------------------------------------------------------------------------------

// The percentage for a recovery year (0 is the first), or 0 past the table.
function tablePercent(asset, convention, yearIndex) {
  const p = placed(asset)
  if (isReal(asset)) {
    if (yearIndex === 0) return NONRESIDENTIAL_REAL_FIRST_YEAR[p.month - 1]
    if (yearIndex < 39) return NONRESIDENTIAL_REAL_MIDDLE_YEAR
    // The last (40th) year mirrors the first: month 1 gets what month 12 got.
    if (yearIndex === 39) return NONRESIDENTIAL_REAL_FIRST_YEAR[MONTHS_PER_YEAR - p.month]
    return 0
  }
  const years = classOf(asset.class).years
  const table = convention === 'MQ' ? MID_QUARTER[quarterOf(p.month)][years] : HALF_YEAR[years]
  return table[yearIndex] ?? 0
}

// What fraction of a full year's depreciation the year of disposal gets.
function disposalFraction(asset, convention) {
  const d = disposed(asset)
  if (isReal(asset)) return (d.month - 0.5) / MONTHS_PER_YEAR
  if (convention === 'MQ') return [0.125, 0.375, 0.625, 0.875][quarterOf(d.month) - 1]
  return 0.5
}

// --- one asset, one year -----------------------------------------------------------------

//
// What one asset deducts in `year`, as
//   { section179Cents, specialCents, macrsCents, amortizationCents, totalCents,
//     convention, notes: [...] }
// `convention` ('HY' | 'MQ' | 'MM' | null) is the one fixed in the year the asset
// was placed in service: it's decided by everything placed in service then, so
// `assets` is the whole register.
//
export function assetDeduction(asset, year, assets) {
  const out = {
    section179Cents: 0,
    specialCents: 0,
    macrsCents: 0,
    amortizationCents: 0,
    totalCents: 0,
    convention: null,
    notes: [],
  }
  const p = placed(asset)
  const kind = classOf(asset.class)?.kind
  if (!p || !kind) {
    out.notes.push('Needs a class and the date it was placed in service.')
    return out
  }
  if (year < p.year) return out

  if (kind === 'startup' || kind === 'intangible') {
    out.amortizationCents = amortizationFor(asset, year)
    out.totalCents = out.amortizationCents
    return out
  }

  const sold = disposed(asset)
  if (sold && year > sold.year) return out
  if (sold && sold.year === p.year) {
    // Placed in service and disposed of in the same year: no MACRS (Pub. 946).
    if (year === p.year) {
      out.notes.push(
        'Placed in service and disposed of in the same year: no depreciation. A sale also needs Form 4797, which Bizlog doesn’t do.',
      )
    }
    return out
  }

  const convention = kind === 'real' ? 'MM' : usesMidQuarter(assets, p.year) ? 'MQ' : 'HY'
  out.convention = convention

  const basis = basisCents(asset)
  const s179 = year === p.year ? section179Cents(asset) : 0
  const allowance = specialAllowance(asset)
  const specialBase = basis - section179Cents(asset)
  const special = Math.round((specialBase * allowance.percent) / 100)
  if (year === p.year) {
    out.section179Cents = s179
    out.specialCents = special
    if (allowance.note) out.notes.push(allowance.note)
  }

  // What MACRS depreciates: the basis less section 179 and the special allowance.
  const base = basis - section179Cents(asset) - special
  let macrs = Math.round((base * tablePercent(asset, convention, year - p.year)) / 100)
  if (sold && year === sold.year) macrs = Math.round(macrs * disposalFraction(asset, convention))
  out.macrsCents = macrs

  if (sold && year === sold.year) {
    out.notes.push(
      'Disposed of this year, so this year’s depreciation is part of a year. A sale also needs Form 4797, which Bizlog doesn’t do.',
    )
  }
  out.totalCents = out.section179Cents + out.specialCents + out.macrsCents
  return out
}

// --- amortization -------------------------------------------------------------------------

// Months of amortization from the month it began through the end of `year`, capped at 180.
function monthsThrough(asset, year) {
  const p = placed(asset)
  if (!p || year < p.year) return 0
  const months = (year - p.year) * MONTHS_PER_YEAR + (MONTHS_PER_YEAR - p.month + 1)
  return Math.min(months, RULES.amortizationMonths.value)
}

// What start-up costs can be deducted outright in the first year: up to $5,000,
// less what the total costs exceed $50,000 by, and not below zero.
export function startupDeductionCents(totalCents) {
  const cap = RULES.startupDeductionCents.value
  const over = Math.max(0, totalCents - RULES.startupPhaseOutCents.value)
  return Math.max(0, Math.min(totalCents, cap - over))
}

// What's amortized in `year`: any outright start-up deduction in the first year,
// and the rest in equal monthly parts over 180 months, rounded so the parts add
// up to exactly what there was to amortize.
export function amortizationFor(asset, year) {
  const p = placed(asset)
  if (!p || year < p.year) return 0
  const total = Math.max(0, cents(asset.cost))
  const deductNow =
    classOf(asset.class)?.kind === 'startup' && asset.election !== STARTUP_AMORTIZE_ALL
      ? startupDeductionCents(total)
      : 0
  const remainder = total - deductNow
  const through = (y) =>
    Math.round((remainder * monthsThrough(asset, y)) / RULES.amortizationMonths.value)
  return (year === p.year ? deductNow : 0) + through(year) - through(year - 1)
}

// --- the register for a year ----------------------------------------------------------------

//
// Everything the register deducts in `year`:
//   {
//     rows: [{ asset, ...assetDeduction }],      the assets with something to show
//     depreciationCents    section 179 + special allowance + MACRS (Schedule C, line 13)
//     amortizationCents    start-up costs and intangibles (Schedule C, Part V)
//     section179: { electedCents, limitCents, allowedCents, over, known }
//     midQuarter           whether the mid-quarter convention applies to this year's purchases
//     notes
//   }
//
export function registerForYear(assets, year) {
  const rows = assets
    .map((asset) => ({ asset, ...assetDeduction(asset, year, assets) }))
    .filter((r) => {
      const p = placed(r.asset)
      return r.totalCents !== 0 || r.notes.length > 0 || (p && p.year === year)
    })

  const depreciationCents = rows.reduce(
    (sum, r) => sum + r.section179Cents + r.specialCents + r.macrsCents,
    0,
  )
  const amortizationCents = rows.reduce((sum, r) => sum + r.amortizationCents, 0)

  // Section 179: what was elected against the year's limit, which falls as the
  // cost of 179 property bought this year passes the threshold. (The limit on the
  // business's own income isn't applied; the Summary flags it.)
  const electedCents = rows.reduce((sum, r) => sum + r.section179Cents, 0)
  const limits = section179Limits(year)
  const boughtCents = assets
    .filter((a) => isPersonal(a) && placed(a)?.year === year)
    .reduce((sum, a) => sum + basisCents(a), 0)
  const allowedCents = limits
    ? Math.max(0, limits.limitCents - Math.max(0, boughtCents - limits.thresholdCents))
    : null

  return {
    rows,
    depreciationCents,
    amortizationCents,
    section179: {
      electedCents,
      limitCents: limits?.limitCents ?? null,
      allowedCents,
      over: allowedCents !== null && electedCents > allowedCents,
      known: limits !== null,
    },
    midQuarter: usesMidQuarter(assets, year),
  }
}
