import { decimalSeparator, getLocale } from './locale.js'

//
// Reduces whatever was typed or pasted into a numeric field to digits
// and at most one decimal point: "$1,234.50" -> "1234.50", "5.2.3" ->
// "5.23", "abc" -> "". Only the first "." survives; any later ones are
// dropped rather than the whole tail, so a stray extra dot while typing
// never discards what came after it.
//
// The result always uses "." as its point, whatever the person's locale — it
// is the form the rest of the app and the Sheet work in; showDecimal turns it
// back into what they'd type. Where the locale's own point is a comma (German,
// French, Spanish, ...), a comma is the point and a "." beside one is a
// thousands mark ("1.234,50" -> "1234.50"). A "." alone is still taken as the
// point, so "0.725" typed on a keyboard that has one is not mistaken for 725.
// Where it is a ".", commas are thousands marks and are dropped, as ever.
//
export function sanitizeNumeric(raw, locale = getLocale()) {
  let value = String(raw).replace(/[^\d.,]/g, '')
  if (decimalSeparator(locale) === ',') {
    if (value.includes(',')) {
      const [whole, ...fraction] = value.replace(/\./g, '').split(',')
      value = `${whole}.${fraction.join('')}`
    }
  } else {
    value = value.replace(/,/g, '')
  }
  const firstDot = value.indexOf('.')
  if (firstDot !== -1) {
    value = value.slice(0, firstDot + 1) + value.slice(firstDot + 1).replace(/\./g, '')
  }
  return value
}

// A sanitized value as the person's locale writes it: "1234.5" -> "1234,5".
export function showDecimal(value, locale = getLocale()) {
  return String(value).replace('.', decimalSeparator(locale))
}
