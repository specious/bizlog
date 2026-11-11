//
// Which expenses the IRS expects a receipt for, and which of those don't have
// one. Pure, so it's tested.
//
// Publication 463: documentary evidence (a receipt, paid bill, or the like) is
// required for any lodging expense, whatever it cost, and for any other
// expense of $75 or more. Below that, a written record made at the time is
// generally enough. (There's an exception for transportation costs when a
// receipt isn't readily available; the app can't tell those apart, so it flags
// and the person decides.)
//
// This only flags — it's a prompt to go and find the receipt, never a verdict
// on what's deductible.
//
export const RECEIPT_THRESHOLD = 75

// Lodging isn't a category of its own (it's part of Travel), so it's recognised
// by what the expense says it is.
const LODGING = /\b(hotel|motel|inn|lodging|resort|hostel|airbnb|vrbo|bed (and|&) breakfast|b&b)\b/i

// 'lodging' | 'amount' — why this expense needs a receipt — or null if it
// doesn't. Works on any expense's `fields`.
export function receiptRule(fields) {
  const text = `${fields.vendor ?? ''} ${fields.description ?? ''} ${fields.notes ?? ''}`
  if (LODGING.test(text)) return 'lodging'
  // Whole cents, so 74.995 isn't flagged and 75.00 is.
  if (Math.round((Number(fields.amount) || 0) * 100) >= RECEIPT_THRESHOLD * 100) return 'amount'
  return null
}

// Whether an entry has something attached, in whichever shape it's held: a row
// read from the Sheet (`hasEvidence`, `evidenceUrl`), or a record on this
// device (a Drive link, or files still waiting to upload).
export function hasReceipt(entry) {
  if (entry.receiptsLost) return false
  return Boolean(
    entry.hasEvidence ||
    entry.evidenceUrl ||
    entry.files?.length ||
    entry.photo ||
    entry.uploadProgress?.url,
  )
}

// The rule an entry breaks, or null: an expense that the IRS wants a receipt
// for, that doesn't have one.
export function missingReceipt(entry) {
  if (entry.type !== 'expense' || hasReceipt(entry)) return null
  return receiptRule(entry.fields)
}

// The sentence that goes with a rule, for an entry or for the form.
export function receiptRuleText(rule) {
  return rule === 'lodging'
    ? 'The IRS requires a receipt for lodging, whatever it costs.'
    : `The IRS requires a receipt for expenses of $${RECEIPT_THRESHOLD} or more.`
}
