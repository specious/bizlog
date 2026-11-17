import { entryType } from './entry-types.js'
import { incomeParts } from './income.js'
import { formatMonthYear } from './format.js'
import { dollars, toCents, tripCents } from './money.js'

export function monthKey(dateStr) {
  return dateStr?.slice(0, 7) || 'unknown'
}

export function monthLabel(key) {
  if (key === 'unknown') return 'Undated'
  const [y, m] = key.split('-').map(Number)
  return formatMonthYear(y, m)
}

// Consecutive-run grouping, not a full re-sort — entries() is already
// date-descending from fetchLedger, so same-month entries are already
// adjacent; this just draws the boundaries.
//
// totalAmount is a combined dollar figure — expense amounts and mileage
// deductions added into the same running total — which is deliberate
// (a month's total business cost in one number) but worth flagging
// since neither the field name nor the header it feeds says so on its
// own; totalMiles is tracked separately alongside it purely for
// display, not folded into any calculation. The sum is kept in whole cents
// (see money.js), each trip rounded the way the Sheet's Amount cell and the
// year summary round it, so a month here adds up to what they do.
//
// `uncounted(entry)`, when given, names entries that are listed but left out of
// the totals — an entry marked for deletion is still on screen (so it can be
// taken back) but is no longer part of what the month adds up to.
export function groupByMonth(list, uncounted = () => false) {
  const groups = []
  let current = null
  for (const entry of list) {
    const key = monthKey(entry.fields.date)
    if (!current || current.key !== key) {
      current = {
        key,
        label: monthLabel(key),
        entries: [],
        totalCents: 0,
        totalMiles: 0,
        incomeCents: 0,
      }
      groups.push(current)
    }
    current.entries.push(entry)
    if (uncounted(entry)) continue
    entryType(entry.type) // a type that isn't registered is a bug, not a trip
    if (entry.type === 'expense') current.totalCents += toCents(entry.fields.amount)
    else if (entry.type === 'mileage') {
      current.totalMiles += Number(entry.fields.miles) || 0
      current.totalCents += tripCents(entry.fields)
    } else if (entry.type === 'income') {
      // What came in, kept apart from what went out; a refund given is taken off.
      const p = incomeParts(entry.fields, toCents(entry.fields.amount))
      current.incomeCents += p.line1 + p.line6 - p.line2
    }
  }
  for (const group of groups) {
    group.totalAmount = dollars(group.totalCents)
    group.incomeAmount = dollars(group.incomeCents)
  }
  return groups
}
