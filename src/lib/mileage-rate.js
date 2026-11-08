//
// IRS optional standard mileage rate for business use of a vehicle,
// $/mile, by effective date. The IRS usually updates this once a year,
// but issued a rare mid-year change in 2026 — so this is a table, not a
// constant. When a new rate is announced, add a row; nothing else in the
// app needs to change. Source: https://www.irs.gov/tax-professionals/standard-mileage-rates
//
const RATE_TABLE = [
  { from: '2025-01-01', rate: 0.7 },
  { from: '2026-01-01', rate: 0.725 },
  { from: '2026-07-01', rate: 0.76 },
]

//
// Returns the rate in effect on the given ISO date (defaults to today).
// Falls back to the oldest known rate for dates before the table starts.
//
export function mileageRateFor(dateISO) {
  const date = dateISO || new Date().toISOString().slice(0, 10)
  let current = RATE_TABLE[0].rate
  for (const entry of RATE_TABLE) {
    if (date >= entry.from) current = entry.rate
    else break
  }
  return current
}
