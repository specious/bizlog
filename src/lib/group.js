export function monthKey(dateStr) {
  return dateStr?.slice(0, 7) || 'unknown'
}

export function monthLabel(key) {
  if (key === 'unknown') return 'Undated'
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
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
// display, not folded into any calculation.
export function groupByMonth(list) {
  const groups = []
  let current = null
  for (const entry of list) {
    const key = monthKey(entry.fields.date)
    if (!current || current.key !== key) {
      current = { key, label: monthLabel(key), entries: [], totalAmount: 0, totalMiles: 0 }
      groups.push(current)
    }
    current.entries.push(entry)
    if (entry.type === 'expense') current.totalAmount += Number(entry.fields.amount) || 0
    else {
      current.totalMiles += Number(entry.fields.miles) || 0
      current.totalAmount += (Number(entry.fields.miles) || 0) * (Number(entry.fields.rate) || 0)
    }
  }
  return groups
}
