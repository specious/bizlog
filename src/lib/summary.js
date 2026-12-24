import {
  CONTRACT_LABOR_CATEGORY,
  EQUIPMENT_CATEGORY,
  EXPENSE_CATEGORIES,
  GIFTS_CATEGORY,
  GIFT_LIMIT_CENTS,
  MEALS_CATEGORY,
  SCHEDULE_C_LINES,
  VEHICLE_CATEGORY,
} from './categories.js'
import { excusedReceipt, missingReceipt } from './receipts.js'
import { detailGaps, isMeal, MEAL_ON_TRAVEL, MEAL_WITH_ASSOCIATE } from './expense-details.js'
import { vehicleYear } from './mileage-log.js'
import { partIV, sameVehicleName } from './vehicle-records.js'
import { toCents, tripCents } from './money.js'
import { RULES, contractorThresholdCents } from './rules.js'
import { incomeParts } from './income.js'
import { lateCount } from './lateness.js'
import { missingBasics } from './completeness.js'

//
// The year-end rollup: what was spent by category and by month, the mileage
// deduction, and what's still missing a receipt. Pure, so it's tested.
//
// It's computed from the Ledger's entries (see ledger.js's fetchLedger),
// which carry everything it needs, so it works offline from the last copy
// and costs no request of its own.
//
// Money is added up in whole cents (see money.js), each trip rounded the way
// the Sheet's own Amount column rounds it, so the two always add up alike.
//

// The IRS's own thresholds that the summary points out (see summarize): the
// per-item amount up to which equipment can generally be deducted outright (the
// de minimis safe harbor), and what paying one contractor in a year obliges the
// payer to report on Form 1099-NEC — $600 until the end of 2025, $2,000 from 2026.
const EQUIPMENT_SAFE_HARBOR_CENTS = RULES.deMinimisSafeHarborCents.value

const yearOf = (entry) => Number(String(entry.fields.date).slice(0, 4)) || null

// The years that have entries, newest first.
export function yearsWithEntries(entries) {
  return [...new Set(entries.map(yearOf).filter(Boolean))].sort((a, b) => b - a)
}

// The entries dated in `year`.
export const entriesOfYear = (entries, year) => entries.filter((e) => yearOf(e) === year)

export function summarize(entries, year, vehicleRecords = [], extras = {}) {
  const inYear = entriesOfYear(entries, year)
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    expenseCents: 0,
    mileageCents: 0,
    incomeCents: 0,
    miles: 0,
    count: 0,
  }))
  const categories = new Map()
  let expenseCents = 0
  let mileageCents = 0
  let miles = 0
  let trips = 0
  let expenseCount = 0
  const missing = { count: 0, cents: 0 }
  const excused = { count: 0, cents: 0 }
  // Meals by what they were (see expense-details.js), and how many expenses still lack
  // what the IRS asks about them, by what's missing.
  const meals = { count: 0, cents: 0, withAssociate: 0, onTravel: 0 }
  const gaps = {
    'meal-type': 0,
    associates: 0,
    destination: 0,
    'travel-dates': 0,
    'vehicle-info': 0,
    'gift-recipient': 0,
  }
  const trippedEntries = []
  // Gifts by who they were for (an unnamed one is a person of its own, which is
  // as generous to the person as the IRS's $25-a-person limit lets us be, and is
  // flagged), what each contractor was paid, and the purchases big enough that
  // equipment rules may apply.
  // Income, by kind, by payer, and by the form its payer is expected to send.
  const income = { count: 0, line1Cents: 0, line2Cents: 0, line6Cents: 0 }
  const incomeKinds = new Map()
  const incomePayers = new Map()
  const incomeForms = new Map()
  const giftBuckets = new Map()
  const payees = new Map()
  const bigPurchases = []

  for (const entry of inYear) {
    const month = months[Number(String(entry.fields.date).slice(5, 7)) - 1]
    if (!month) continue // a date that isn't one: it can't be placed in a month
    month.count++
    if (entry.type === 'expense') {
      const c = toCents(entry.fields.amount)
      const name = entry.fields.category || 'Uncategorized'
      const row = categories.get(name) ?? { category: name, cents: 0, count: 0 }
      row.cents += c
      row.count++
      categories.set(name, row)
      expenseCents += c
      expenseCount++
      month.expenseCents += c
      if (isMeal(name)) {
        meals.count++
        meals.cents += c
        if (entry.fields.mealType === MEAL_WITH_ASSOCIATE) meals.withAssociate++
        if (entry.fields.mealType === MEAL_ON_TRAVEL) meals.onTravel++
      }
      if (name === GIFTS_CATEGORY) {
        const who = String(entry.fields.businessAssociates ?? '').trim()
        const key = who ? who.toLowerCase() : `unnamed:${giftBuckets.size}`
        const bucket = giftBuckets.get(key) ?? { recipient: who, cents: 0 }
        bucket.cents += c
        giftBuckets.set(key, bucket)
      }
      if (name === CONTRACT_LABOR_CATEGORY) {
        const payee = String(entry.fields.vendor ?? '').trim()
        const key = payee.toLowerCase()
        const row = payees.get(key) ?? { payee, cents: 0, count: 0 }
        row.cents += c
        row.count++
        payees.set(key, row)
      }
      if (name === EQUIPMENT_CATEGORY && c > EQUIPMENT_SAFE_HARBOR_CENTS) {
        bigPurchases.push({ vendor: entry.fields.vendor, date: entry.fields.date, cents: c })
      }
      for (const gap of detailGaps(entry.fields)) gaps[gap.key]++
      if (missingReceipt(entry)) {
        missing.count++
        missing.cents += c
      } else if (excusedReceipt(entry)) {
        excused.count++
        excused.cents += c
      }
    } else if (entry.type === 'income') {
      const c = toCents(entry.fields.amount)
      const parts = incomeParts(entry.fields, c)
      // What it adds to income: sales and other income count, a refund given is
      // taken off.
      const signed = parts.line1 + parts.line6 - parts.line2
      income.count++
      income.line1Cents += parts.line1
      income.line2Cents += parts.line2
      income.line6Cents += parts.line6
      month.incomeCents += signed
      const kind = entry.fields.kind || 'Uncategorized'
      const k = incomeKinds.get(kind) ?? { kind, cents: 0, count: 0 }
      k.cents += c
      k.count++
      incomeKinds.set(kind, k)
      const payer = String(entry.fields.payer ?? '').trim()
      const p = incomePayers.get(payer.toLowerCase()) ?? { payer, cents: 0, count: 0 }
      p.cents += signed
      p.count++
      incomePayers.set(payer.toLowerCase(), p)
      if (entry.fields.form) {
        incomeForms.set(entry.fields.form, (incomeForms.get(entry.fields.form) ?? 0) + signed)
      }
    } else if (entry.type === 'mileage') {
      const c = tripCents(entry.fields)
      mileageCents += c
      miles += Number(entry.fields.miles) || 0
      trips++
      trippedEntries.push(entry)
      month.mileageCents += c
      month.miles += Number(entry.fields.miles) || 0
    }
  }

  // Schedule C's own order first, then anything else by size.
  const order = (name) => {
    const i = EXPENSE_CATEGORIES.indexOf(name)
    return i === -1 ? EXPENSE_CATEGORIES.length : i
  }
  const gifts = {
    count: categories.get(GIFTS_CATEGORY)?.count ?? 0,
    cents: categories.get(GIFTS_CATEGORY)?.cents ?? 0,
    deductibleCents: [...giftBuckets.values()].reduce(
      (sum, g) => sum + Math.min(g.cents, GIFT_LIMIT_CENTS),
      0,
    ),
    // Who was given more than the limit, and how much.
    over: [...giftBuckets.values()].filter((g) => g.recipient && g.cents > GIFT_LIMIT_CENTS),
  }
  const deductible = (row) =>
    row.category === MEALS_CATEGORY
      ? Math.round(row.cents / 2)
      : row.category === GIFTS_CATEGORY
        ? gifts.deductibleCents
        : row.cents
  const byCategory = [...categories.values()]
    .map((row) => ({
      ...row,
      line: SCHEDULE_C_LINES[row.category] ?? null,
      // What counts toward the deduction, where that isn't all of it.
      deductibleCents: deductible(row),
    }))
    .sort((a, b) => order(a.category) - order(b.category) || b.cents - a.cents)

  const vehicle = categories.get(VEHICLE_CATEGORY)

  // Each vehicle's year: its trips, and the Schedule C, Part IV record kept
  // for it (see vehicle-records.js) with the business miles filled in from the
  // trips. A record for a vehicle with no trips is still shown; a vehicle with
  // trips and no complete record is counted as something to finish.
  const vehicles = vehicleYear(trippedEntries).map((v) => ({ ...v, record: null, partIV: null }))
  for (const record of vehicleRecords.filter((r) => r.fields.year === year)) {
    const match = vehicles.find((v) => sameVehicleName(v.vehicle, record.fields.vehicle))
    if (match) match.record = record
    else {
      vehicles.push({
        vehicle: record.fields.vehicle,
        trips: 0,
        miles: 0,
        odometer: null,
        record,
        partIV: null,
      })
    }
  }
  for (const v of vehicles) {
    if (v.record) v.partIV = partIV(v.record.fields, v.miles)
    if (v.trips > 0 && (!v.partIV || v.partIV.missing.length > 0)) gaps['vehicle-info']++
  }

  return {
    year,
    entryCount: inYear.length,
    expenseCount,
    expenseCents,
    deductibleExpenseCents: byCategory.reduce((sum, r) => sum + r.deductibleCents, 0),
    mileage: { trips, miles, cents: mileageCents },
    income: {
      ...income,
      // Schedule C: line 3 is line 1 less returns (line 2); line 7, gross income,
      // adds the other income (line 6). No cost of goods sold is subtracted yet.
      grossIncomeCents: income.line1Cents - income.line2Cents + income.line6Cents,
      byKind: [...incomeKinds.values()].sort((a, b) => b.cents - a.cents),
      byPayer: [...incomePayers.values()].sort((a, b) => b.cents - a.cents),
      // What the person expected each kind of Form 1099 to cover, to compare
      // with the forms that actually arrive.
      byForm: [...incomeForms.entries()]
        .map(([form, cents]) => ({ form, cents }))
        .sort((a, b) => b.cents - a.cents),
    },
    // Income less what was spent and driven, the deductible way (meals at half,
    // gifts at the limit), and less the other deductions worked out elsewhere
    // (`extras.deductionsCents`: depreciation, amortization, home office):
    // roughly Schedule C's bottom line. A worksheet figure for a preparer, not a
    // tax calculation.
    profitBeforeExtrasCents:
      income.line1Cents -
      income.line2Cents +
      income.line6Cents -
      byCategory.reduce((sum, r) => sum + r.deductibleCents, 0) -
      mileageCents,
    profitCents:
      income.line1Cents -
      income.line2Cents +
      income.line6Cents -
      byCategory.reduce((sum, r) => sum + r.deductibleCents, 0) -
      mileageCents -
      (extras.deductionsCents ?? 0),
    vehicles,
    gifts,
    // What each contractor was paid, and the amount at which paying one of them
    // generally means a Form 1099-NEC (see contractorThresholdCents).
    contractors: {
      thresholdCents: contractorThresholdCents(year),
      payees: [...payees.values()]
        .map((p) => ({ ...p, reportable: p.cents >= contractorThresholdCents(year) }))
        .sort((a, b) => b.cents - a.cents),
    },
    // Equipment bought for more than the safe-harbor amount, which may need to
    // be depreciated or expensed under Section 179 rather than deducted outright.
    bigPurchases,
    meals: {
      ...meals,
      // The 50% limit; what counts toward the deduction.
      deductibleCents: Math.round(meals.cents / 2),
    },
    // Expenses the IRS's questions about aren't answered for — a meal with no
    // kind or associate noted, travel with no destination or dates. A prompt for
    // the person to fix in the Ledger, never an error.
    gaps: { ...gaps, total: Object.values(gaps).reduce((a, b) => a + b, 0) },
    byCategory,
    byMonth: months,
    missingReceipts: missing,
    // Entries saved without everything that says what they were and adds them up
    // (see completeness.js): the totals leave out whatever hasn't been filled in.
    incomplete: inYear.filter((e) => missingBasics(e).length > 0).length,
    // How many of the year's entries were logged more than a week after their
    // date (see lateness.js) — a fact for the person and their accountant, not
    // a fault: catching up on old receipts is ordinary.
    late: lateCount(inYear),
    // Expenses the IRS asks a receipt for that went without, each with the
    // reason the person gave — not a problem to fix, but worth an accountant's eye.
    excusedReceipts: excused,
    // The standard mileage rate is in place of the actual costs of running the
    // car — gas, repairs, insurance — so a year with both deserves a second look
    // (parking and tolls are the exception, and are claimed on top).
    vehicleOverlap: trips > 0 && vehicle ? { cents: vehicle.cents, count: vehicle.count } : null,
  }
}

// The entries a year's report itemises, oldest first — the order an accountant
// reads a ledger in.
export function itemize(entries, year) {
  return entriesOfYear(entries, year).sort(
    (a, b) => a.fields.date.localeCompare(b.fields.date) || a.loggedAt.localeCompare(b.loggedAt),
  )
}
