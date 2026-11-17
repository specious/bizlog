import { RULES } from './rules.js'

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
// A flag can be set aside by saying why there's no receipt (a `noReceiptReason`
// on the expense, stored in the Sheet beside it). That doesn't make the
// expense compliant and the app doesn't pretend it does: it's the person's
// recorded explanation, kept with the entry and listed on the year's report
// so an accountant sees every expense that went without, and why. It stops
// the entry nagging, and no more.
//
export const RECEIPT_THRESHOLD = RULES.receiptThresholdCents.value / 100

// The reasons offered, most common first. Anything else is written out.
// Publication 463 allows other adequate evidence where a receipt can't be had
// (and names transportation specifically), which is what the second is.
export const NO_RECEIPT_REASONS = [
  'Lost, or never given one',
  'Transportation — receipt not readily available',
]
export const MIN_OTHER_REASON_LENGTH = 3

// The chip that opens the free-text box. Not stored: what's saved is the text.
export const OTHER_REASON = 'other'

// The reason to store, from the form's two pieces of state — '' while nothing
// has been chosen or the explanation is too short to mean anything.
export function reasonFrom(choice, other) {
  if (choice === OTHER_REASON) {
    const text = other.trim()
    return text.length >= MIN_OTHER_REASON_LENGTH ? text : ''
  }
  return choice
}

// The form's two pieces of state for a reason already stored.
export function stateFrom(reason) {
  if (!reason) return { choice: '', other: '' }
  return NO_RECEIPT_REASONS.includes(reason)
    ? { choice: reason, other: '' }
    : { choice: OTHER_REASON, other: reason }
}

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

// What the person said about why there's no receipt, or ''.
export const receiptReason = (entry) => String(entry.fields?.noReceiptReason ?? '').trim()

// The rule an entry breaks, or null: an expense that the IRS wants a receipt
// for, that doesn't have one, and hasn't been given a reason.
export function missingReceipt(entry) {
  if (entry.type !== 'expense' || hasReceipt(entry) || receiptReason(entry)) return null
  return receiptRule(entry.fields)
}

// The rule an entry set aside: the same, but with a reason given. A receipt
// that turns up later makes this null again — it then has what was asked for.
export function excusedReceipt(entry) {
  if (entry.type !== 'expense' || hasReceipt(entry) || !receiptReason(entry)) return null
  return receiptRule(entry.fields)
}

// The sentence that goes with a rule, for an entry or for the form.
export function receiptRuleText(rule) {
  return rule === 'lodging'
    ? 'The IRS requires a receipt for lodging, whatever it costs.'
    : `The IRS requires a receipt for expenses of $${RECEIPT_THRESHOLD} or more.`
}
