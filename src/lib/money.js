//
// Money is counted in whole cents wherever it is added up, compared or
// written to the Sheet. Adding dollars as floats drifts (0.1 + 0.2), and a
// total that is a cent off the Sheet's own is exactly the kind of discrepancy
// an accountant stops trusting a report over.
//
// One definition of the rounding, used by the Sheet's Amount column, the
// Ledger's month totals, the year summary and the receipt bundle's index, so
// they can never disagree about what a trip or an expense came to.
//

// A float product like 12.4 * 0.76 * 100 can land a hair either side of the
// value it stands for (703.4999999999999 for 703.5), which Math.round then
// rounds the wrong way. Twelve significant digits is far more than any amount
// here needs and far fewer than the float noise, so it is cut off first.
// Halves round up, as people round them.
function roundCents(x) {
  if (!Number.isFinite(x)) return 0
  const clean = Number(Math.abs(x).toPrecision(12))
  return Math.sign(x) * Math.round(clean)
}

// Whole cents from a dollar amount, given as a number or as typed.
export const toCents = (dollars) => roundCents((Number(dollars) || 0) * 100)

// A trip's deduction in cents, rounded per trip.
export const tripCents = (fields) =>
  roundCents((Number(fields.miles) || 0) * (Number(fields.rate) || 0) * 100)

export const dollars = (cents) => cents / 100

// What the Sheet's Amount cell is given: a number, not text. Text such as
// "1234.50" is read by Sheets in the spreadsheet's own locale, where a German
// or French one takes the "." for a thousands separator or the start of a
// date; a JSON number is a number in every locale.
export const sheetAmount = (cents) => cents / 100
