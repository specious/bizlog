import {
  EXPENSE_CATEGORIES,
  MEALS_CATEGORY,
  SCHEDULE_C_LINES,
  VEHICLE_CATEGORY,
} from './categories.js'
import { missingReceipt } from './receipts.js'

//
// The year-end rollup: what was spent by category and by month, the mileage
// deduction, and what's still missing a receipt. Pure, so it's tested.
//
// It's computed from the Ledger's entries (see ledger.js's fetchLedger),
// which carry everything it needs, so it works offline from the last copy
// and costs no request of its own.
//
// Money is added up in whole cents. Adding dollars as floats drifts (0.1 +
// 0.2), and a total that is a cent off the Sheet's own is exactly the kind of
// discrepancy an accountant stops trusting a report over.
//

const cents = (dollars) => Math.round((Number(dollars) || 0) * 100)

// A trip's deduction in cents, rounded per trip — the way the Sheet's own
// Amount column is (see buildMileageRow), so the two always add up alike.
export const tripCents = (fields) => cents(Number(fields.miles) * Number(fields.rate))

const yearOf = (entry) => Number(String(entry.fields.date).slice(0, 4)) || null

// The years that have entries, newest first.
export function yearsWithEntries(entries) {
  return [...new Set(entries.map(yearOf).filter(Boolean))].sort((a, b) => b - a)
}

// The entries dated in `year`.
export const entriesOfYear = (entries, year) => entries.filter((e) => yearOf(e) === year)

export function summarize(entries, year) {
  const inYear = entriesOfYear(entries, year)
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    expenseCents: 0,
    mileageCents: 0,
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

  for (const entry of inYear) {
    const month = months[Number(String(entry.fields.date).slice(5, 7)) - 1]
    if (!month) continue // a date that isn't one: it can't be placed in a month
    month.count++
    if (entry.type === 'expense') {
      const c = cents(entry.fields.amount)
      const name = entry.fields.category || 'Uncategorized'
      const row = categories.get(name) ?? { category: name, cents: 0, count: 0 }
      row.cents += c
      row.count++
      categories.set(name, row)
      expenseCents += c
      expenseCount++
      month.expenseCents += c
      if (missingReceipt(entry)) {
        missing.count++
        missing.cents += c
      }
    } else {
      const c = tripCents(entry.fields)
      mileageCents += c
      miles += Number(entry.fields.miles) || 0
      trips++
      month.mileageCents += c
      month.miles += Number(entry.fields.miles) || 0
    }
  }

  // Schedule C's own order first, then anything else by size.
  const order = (name) => {
    const i = EXPENSE_CATEGORIES.indexOf(name)
    return i === -1 ? EXPENSE_CATEGORIES.length : i
  }
  const byCategory = [...categories.values()]
    .map((row) => ({
      ...row,
      line: SCHEDULE_C_LINES[row.category] ?? null,
      // What counts toward the deduction, where that isn't all of it.
      deductibleCents: row.category === MEALS_CATEGORY ? Math.round(row.cents / 2) : row.cents,
    }))
    .sort((a, b) => order(a.category) - order(b.category) || b.cents - a.cents)

  const vehicle = categories.get(VEHICLE_CATEGORY)
  return {
    year,
    entryCount: inYear.length,
    expenseCount,
    expenseCents,
    deductibleExpenseCents: byCategory.reduce((sum, r) => sum + r.deductibleCents, 0),
    mileage: { trips, miles, cents: mileageCents },
    byCategory,
    byMonth: months,
    missingReceipts: missing,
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

export const dollars = (c) => c / 100
