//
// What an entry still lacks of the basics that say what it was and let it be
// added up. None of these is needed to save: someone at a counter or a curb can
// put down what they have and finish later. So what's missing is said wherever
// the entry is listed, and counted in the year's summary, until it's filled in.
// Pure, so it's tested.
//
// (The questions only some expenses raise — who a meal was with, where a trip
// went — are expense-details.js's, and a missing receipt is receipts.js's.)
//

const hasText = (value) => String(value ?? '').trim() !== ''

// A figure that has been filled in. Zero counts as not: nothing was spent,
// earned or driven, and the Sheet reads an empty amount back as 0.
export function hasFigure(value) {
  const n = Number(value)
  return Number.isFinite(n) && n !== 0
}

const BASICS = {
  expense: [
    ['amount', 'amount', hasFigure],
    ['vendor', 'vendor', hasText],
    ['category', 'category', hasText],
    ['date', 'date', hasText],
  ],
  mileage: [
    ['miles', 'miles', hasFigure],
    ['from', 'start', hasText],
    ['to', 'destination', hasText],
    ['date', 'date', hasText],
  ],
  income: [
    ['amount', 'amount', hasFigure],
    ['payer', 'payer', hasText],
    ['date', 'date', hasText],
  ],
}

// What's missing from an entry ({ type, fields }), as words: ['amount', 'vendor'].
export function missingBasics(entry) {
  return (BASICS[entry.type] ?? [])
    .filter(([field, , filled]) => !filled(entry.fields[field]))
    .map(([, word]) => word)
}

// "amount", "amount and vendor", "amount, vendor and date".
export function listInWords(words) {
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
    : (words[0] ?? '')
}

// The flag shown on an entry that isn't finished, or null.
export function missingLabel(entry) {
  const missing = missingBasics(entry)
  return missing.length > 0 ? `Needs ${listInWords(missing)}` : null
}

//
// Whether a new form holds anything at all: `values` are the things the person
// typed, chose or attached, each either what was entered or, for a choice that
// starts on a default, whether they changed it. A form with none of it is
// blank, and a blank entry is the one thing there's no point in saving.
//
export function anythingEntered(values) {
  return values.some((v) => (typeof v === 'string' ? v.trim() !== '' : Boolean(v)))
}
