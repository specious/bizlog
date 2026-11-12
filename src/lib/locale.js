//
// The language and region the app formats dates, times and numbers for. It is
// the browser's, set once at launch (see main.jsx); the formatters in
// format.js read it from here. Until something sets it, and in tests, it is
// en-US, so formatted output never depends on the machine it runs on.
//
// Only formatting follows it. The words in the app are English, and the
// currency stays US dollars (the categories, mileage rates and receipt rules
// are the IRS's).
//
const DEFAULT_LOCALE = 'en-US'

let current = DEFAULT_LOCALE

// A tag the runtime can format with, or the default.
function usable(tag) {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag)
    if (!canonical) return DEFAULT_LOCALE
    // Canonical but unsupported tags are quietly matched to something else by
    // Intl; ask what it would really use.
    return new Intl.NumberFormat(canonical).resolvedOptions().locale
  } catch {
    return DEFAULT_LOCALE
  }
}

export function setLocale(tag) {
  current = tag ? usable(tag) : DEFAULT_LOCALE
}

export const getLocale = () => current

// The browser's preferred language, for main.jsx to hand to setLocale.
export function browserLocale() {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE
  return navigator.languages?.[0] || navigator.language || DEFAULT_LOCALE
}

//
// The character this locale puts between a number's whole and fractional parts
// ("." in en-US, "," in de-DE), and the one it groups thousands with.
//
export function decimalSeparator(locale = current) {
  return new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal').value
}

export function groupSeparator(locale = current) {
  return new Intl.NumberFormat(locale).formatToParts(1000000).find((p) => p.type === 'group')?.value
}
