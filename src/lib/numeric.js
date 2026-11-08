//
// Reduces whatever was typed or pasted into a numeric field to digits
// and at most one decimal point: "$1,234.50" -> "1234.50", "5.2.3" ->
// "5.23", "abc" -> "". Only the first "." survives; any later ones are
// dropped rather than the whole tail, so a stray extra dot while typing
// never discards what came after it.
//
export function sanitizeNumeric(raw) {
  let value = String(raw).replace(/[^\d.]/g, '')
  const firstDot = value.indexOf('.')
  if (firstDot !== -1) {
    value = value.slice(0, firstDot + 1) + value.slice(firstDot + 1).replace(/\./g, '')
  }
  return value
}
