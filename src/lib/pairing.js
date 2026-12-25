import { daysBetween, similarity } from './duplicates.js'
import { sameFile } from './attachments.js'
import { PAYMENT_METHODS } from './categories.js'

//
// A receipt and the line of a statement for the same purchase. Brought in
// separately they are two cards, and finishing both would log it twice; paired,
// they are one card: the statement's date, amount and vendor, with the receipt
// attached. Pure, so it's tested.
//
// The merged card is the statement's card (so the line is still known to be on
// the list, and left out or logged by its own key) with `receipt` saying what it
// took in: { card: the receipt card as it was, line: { order, data } as the
// line's card was, paired: the data the two made }. That is enough to separate
// them again.
//
// Nothing here decides that two things are the same purchase. It ranks what
// could be, and the person says.
//

export const isReceiptCard = (card) => card.kind === 'expense' && card.origin.type === 'file'

// A statement line's card that has no receipt yet.
export const canTakeReceipt = (card) =>
  card.kind === 'expense' &&
  card.origin.type === 'statement' &&
  !card.receipt &&
  !(card.files?.length > 0)

const centsOf = (amount) => Math.round(Number(amount) * 100) || 0

const blank = (v) => v === undefined || v === null || v === false || v === ''

export const joinNotes = (first, second) => {
  const a = String(first ?? '').trim()
  const b = String(second ?? '').trim()
  if (!a || a.includes(b)) return a || b
  return b ? `${a} · ${b}` : a
}

//
// The one card a receipt's and a statement line's make, in the place in the
// list given by `order`. What was typed on the receipt's card wins, since it was
// read off the receipt; so does a date the person entered (the day of the
// purchase, where a statement may show the day it posted), but not one that was
// only guessed from the file.
//
export function pairCards(receiptCard, lineCard, { order }) {
  const r = receiptCard.data
  const l = lineCard.data
  const typed = Object.fromEntries(Object.entries(r).filter(([, v]) => !blank(v)))
  const entered = r.date && r.date !== receiptCard.origin.dateGuess ? r.date : ''
  const notes = joinNotes(r.notes, l.notes)
  const data = {
    ...l,
    ...typed,
    date: entered || l.date || r.date || '',
    dateTouched: true,
    ...(notes ? { notes } : {}),
  }
  return {
    ...lineCard,
    order,
    data,
    files: [...(receiptCard.files ?? []), ...(lineCard.files ?? [])],
    receipt: { card: receiptCard, line: { order: lineCard.order, data: l }, paired: data },
  }
}

//
// Takes a pairing back: { receipt, line }, the two cards again. The receipt's is
// as it was. The line's is too, except that anything typed since they were
// paired stays with it, as do files added since.
//
export function separateCards(merged) {
  const { receipt: taken, ...rest } = merged
  // Compared as written: some values are objects, stored and read back.
  const since = Object.fromEntries(
    Object.entries(merged.data).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(taken.paired[key]),
    ),
  )
  const receipts = taken.card.files ?? []
  return {
    receipt: taken.card,
    line: {
      ...rest,
      order: taken.line.order,
      data: { ...taken.line.data, ...since },
      files: (merged.files ?? []).filter((file) => !receipts.some((r) => sameFile(r, file))),
    },
  }
}

//
// The cards one could be paired with, the likeliest first: the same amount, then
// the nearest date, then the order they were brought in. `current` is what the
// card being worked on has so far: { amount, date }, either of which may be
// blank. Returns [{ card, sameAmount, days }].
//
export function rankCandidates(cards, current) {
  const cents = centsOf(current.amount)
  return cards
    .map((card) => ({
      card,
      sameAmount: cents > 0 && centsOf(card.data.amount) === cents,
      days: daysBetween(current.date, card.data.date),
    }))
    .sort((a, b) => {
      if (a.sameAmount !== b.sameAmount) return a.sameAmount ? -1 : 1
      if (a.days !== b.days) return a.days < b.days ? -1 : 1
      return a.card.order - b.card.order
    })
}

// A card is paid a few days before it shows on a statement, rarely more than
// this.
export const MATCH_DAYS = 7

//
// What a receipt being saved looks like it belongs to: the statement lines on
// the list (`lines`: cards), and the expenses logged without a receipt
// (`entries`: as known-entries.js has them), of the same amount within a week.
// The nearest by name, then by date, first. Each is
// { type: 'line', card, days } or { type: 'entry', entry, days }.
//
export function receiptMatches(fields, { lines = [], entries = [] }) {
  const cents = centsOf(fields.amount)
  if (!(cents > 0)) return []
  const near = (amount, date) => {
    if (centsOf(amount) !== cents) return null
    const days = daysBetween(fields.date, date)
    return days <= MATCH_DAYS ? days : null
  }
  const found = []
  for (const card of lines.filter(canTakeReceipt)) {
    const days = near(card.data.amount, card.data.date)
    if (days !== null) found.push({ type: 'line', card, days, name: card.data.vendor })
  }
  for (const entry of entries) {
    if (entry.type !== 'expense' || entry.hasReceipt || entry.deleting || entry.conflict) continue
    const days = near(entry.fields.amount, entry.fields.date)
    if (days !== null) found.push({ type: 'entry', entry, days, name: entry.fields.vendor })
  }
  return found.sort(
    (a, b) =>
      similarity(fields.vendor, b.name) - similarity(fields.vendor, a.name) || a.days - b.days,
  )
}

//
// An expense's fields as saved, taking in the statement line it was matched to
// at the time of saving: a blank vendor, the statement's note, and how the
// statement was paid unless the person chose (`paymentChosen`).
//
export function withLine(fields, lineCard, { paymentChosen = false } = {}) {
  const line = lineCard.data
  const method = PAYMENT_METHODS.find((m) => m.id === line.paymentMethod)
  return {
    ...fields,
    vendor: fields.vendor || line.vendor || '',
    notes: joinNotes(fields.notes, line.notes),
    paymentMethod: !paymentChosen && method ? method.label : fields.paymentMethod,
  }
}
