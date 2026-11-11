//
// IRS optional standard mileage rate for business use of a vehicle,
// $/mile, by effective date. The IRS usually updates this once a year, but
// has changed it mid-year (2022, and again in 2026) — so this is a table,
// not a constant.
//
// The table is kept current by scripts/update-mileage-rates.js, which a
// scheduled workflow runs and turns into a pull request when the IRS
// publishes something new (it can't be read from the browser — see that
// script). It can also be edited by hand: add a row, keep the markers.
// Source: https://www.irs.gov/tax-professionals/standard-mileage-rates
//
// BEGIN RATE_TABLE — rewritten by scripts/update-mileage-rates.js
const RATE_TABLE = [
  { from: '2020-01-01', rate: 0.575 },
  { from: '2021-01-01', rate: 0.56 },
  { from: '2022-01-01', rate: 0.585 },
  { from: '2022-07-01', rate: 0.625 },
  { from: '2023-01-01', rate: 0.655 },
  { from: '2024-01-01', rate: 0.67 },
  { from: '2025-01-01', rate: 0.7 },
  { from: '2026-01-01', rate: 0.725 },
  { from: '2026-07-01', rate: 0.76 },
]
// END RATE_TABLE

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

//
// Whether the table actually knows the rate for a date, as opposed to
// mileageRateFor's fallback answer for it. A rate is known from the start of
// the table through the end of the last year it has a row for — the IRS
// announces next year's rate in the weeks before it takes effect, so on
// 1 January the table can be a year behind and nothing in it says so. The form
// uses this to say "this is the latest rate we have, check it" instead of
// presenting a guess as the IRS's number.
//
// Returns { rate, known, latestFrom }.
//
export function mileageRateStatus(dateISO) {
  const date = dateISO || new Date().toISOString().slice(0, 10)
  const latest = RATE_TABLE[RATE_TABLE.length - 1]
  const known =
    date >= RATE_TABLE[0].from && Number(date.slice(0, 4)) <= Number(latest.from.slice(0, 4))
  return { rate: mileageRateFor(date), known, latestFrom: latest.from }
}
