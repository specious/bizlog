//
// How long after its date an entry was logged. Every entry carries two
// moments: the day the thing happened (Date) and the instant it was saved
// (Logged At, stamped by the app and never changed by it). The gap between them
// is what tells anyone reading the Sheet whether a record was made at the time
// or put together afterwards, and it's worked out from those two cells, not
// declared by the person: there's nothing to switch on when catching up on old
// receipts, and nothing to forget.
//
// Bizlog only reports it. Nothing here blocks or changes an entry, and the
// Sheet is the person's own, so what they do with its columns is theirs to
// answer for. Pure, so it's tested.
//

//
// Past this many days an entry is called "added later" in a list and in the
// year's report. The IRS sets no number: a record made "at or near the time" is
// what counts, and its own example is a weekly log that accounts for the week's
// use (Treas. Reg. §1.274-5T(c)(2)(ii)(A)). A week is Bizlog's reading of that
// example, which is why it only labels the entries beyond it.
//
export const LATE_AFTER_DAYS = 7

const DAY_MS = 86400000

// When an entry was logged, from whichever record it is: a Ledger entry has
// `loggedAt`, one still waiting in the outbox has `createdAt`.
export const loggedAtOf = (entry) => entry?.loggedAt || entry?.createdAt || ''

const pad = (n) => String(n).padStart(2, '0')

// An instant's calendar date where the person is (the Date a form fills in is
// their own day, so it's compared with their own day, not UTC's).
export function localDateOf(iso) {
  const at = new Date(iso)
  if (!iso || Number.isNaN(at.getTime())) return null
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

const dayNumber = (isoDate) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? ''))
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS : null
}

//
// Whole days from `date` (YYYY-MM-DD) to the day `loggedAt` (an ISO instant)
// falls on: 0 for the same day, 9 for nine days later, negative for an entry
// dated after it was logged. Null when either can't be read.
//
export function daysAfter(date, loggedAt) {
  const from = dayNumber(date)
  const to = dayNumber(localDateOf(loggedAt))
  return from === null || to === null ? null : Math.round(to - from)
}

// An entry's gap, or null when it can't be told.
export const gapOf = (entry) => daysAfter(entry?.fields?.date, loggedAtOf(entry))

// Whether it was logged more than LATE_AFTER_DAYS after its date.
export const addedLater = (entry) => {
  const days = gapOf(entry)
  return days !== null && days > LATE_AFTER_DAYS
}

//
// A gap in the words a person would use: "1 day", "5 days", "3 weeks",
// "9 months", "2 years". Coarser as it grows, since "added 412 days later" isn't
// any clearer than "added 14 months later".
//
export function describeGap(days) {
  const n = Math.round(Number(days))
  if (!Number.isFinite(n) || n < 1) return ''
  if (n === 1) return '1 day'
  if (n < 14) return `${n} days`
  if (n < 60) return `${Math.round(n / 7)} weeks`
  if (n < 548) return `${Math.round(n / 30.4375)} months`
  return `${Math.round(n / 365.25)} years`
}

// "Added 3 weeks later" for a list row, or null for an entry logged at the time.
export function addedLabel(entry) {
  return addedLater(entry) ? `Added ${describeGap(gapOf(entry))} later` : null
}

// "5 days after its date" for the entry's own page, which says it from the
// first day, or null for one logged the same day.
export function gapNote(entry) {
  const days = gapOf(entry)
  return days !== null && days >= 1 ? `${describeGap(days)} after its date` : null
}

// How many of `entries` were added later, and out of how many.
export function lateCount(entries) {
  return { count: entries.filter(addedLater).length, of: entries.length }
}

//
// The year's count as a sentence, or null when nothing was added later:
// "5 of 42 entries were logged more than a week after their date." Shared by the
// Summary screen and the PDF so they say it the same way. (The week is
// LATE_AFTER_DAYS, written out.)
//
export function lateSentence({ count, of }) {
  if (!count) return null
  if (count === of) {
    return count === 1
      ? 'The only entry was logged more than a week after its date.'
      : `All ${count} entries were logged more than a week after their date.`
  }
  return count === 1
    ? `1 of ${of} entries was logged more than a week after its date.`
    : `${count} of ${of} entries were logged more than a week after their date.`
}

// For a form: how many days before today a chosen date is, when that's far
// enough back that saving it now is saving it late. Null otherwise.
export function lateByToday(date, now = new Date()) {
  const days = daysAfter(date, now.toISOString())
  return days !== null && days > LATE_AFTER_DAYS ? days : null
}
