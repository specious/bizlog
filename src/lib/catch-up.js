import { daysAfter, localDateOf } from './lateness.js'
import { daysBetween, normalizeText, similarity } from './duplicates.js'
import { kindOf } from './attachments.js'
import { vendorFromDescription } from './statement-csv.js'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from './categories.js'
import { INCOME_KINDS } from './income.js'

//
// Catching up: bringing in what wasn't logged at the time (a box of receipts,
// photos on a phone, a card or bank statement) as a list of cards to finish, one
// by one, in the same forms as any other entry. Nothing here reaches the Sheet:
// a card becomes an entry only when it's saved through the form. This file is
// the pure part — building cards, telling a statement line from what's already
// logged, remembering how a vendor was logged before — and is tested; where the
// list is kept is catch-up-store.js.
//
// A card is { id, businessId, kind: 'expense' | 'income' | 'mileage', order,
// createdAt, origin, data, files }:
//   origin  where it came from: { type: 'file', name, size, lastModified, camera? },
//           { type: 'statement', name, line, key } (key: see lineKeys),
//           { type: 'trips', name, line, key } (a mileage log's row; see tripKeys)
//           or { type: 'repeat', label } (a drive made again and again)
//   data    what the form starts with (its own field names; anything left out
//           starts as it would in a new entry)
//   files   the receipt files to attach (already prepared; see the screen)
//

// --- where a receipt's date might come from ------------------------------------

//
// A guess at the date on a receipt from the file it came in: a photo that has
// been in the library a while was most likely taken when the receipt was new.
// Today's and yesterday's files tell nothing (a camera shot of an old receipt is
// dated today), so they give no guess and the person is asked for the date.
//
export function dateFromFile(file, now = new Date()) {
  const modified = Number(file?.lastModified)
  if (!Number.isFinite(modified) || modified <= 0) return ''
  const day = localDateOf(new Date(modified).toISOString())
  const age = daysAfter(day, now.toISOString())
  return age !== null && age >= 2 ? day : ''
}

// Receipts are photos and PDFs; everything else the picker let through isn't.
export const isReceiptFile = (file) => ['image', 'pdf'].includes(kindOf(file))

// A statement is a CSV.
export const isStatementFile = (file) =>
  /\.(csv|tsv|txt)$/i.test(file?.name || '') || /csv/i.test(file?.type || '')

// --- statement lines ----------------------------------------------------------------

const DAY_NEAR = 3
const SAME_PLACE = 0.6
const MATCH = 0.85

const nameOf = (entry) => (entry.type === 'income' ? entry.fields.payer : entry.fields.vendor)
const centsOf = (entry) => Math.round(Number(entry.fields.amount) * 100)

//
// Gives each statement line a key that says which line it is, so the same line
// in a second export that overlaps the first is recognised: its date, amount,
// direction and description, and which of several identical lines it is
// (two coffees at the same place on the same day are two lines, not one).
//
export function lineKeys(lines) {
  const seen = new Map()
  return lines.map((line) => {
    const base = `${line.date}|${line.cents}|${line.direction}|${normalizeText(line.description)}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...line, key: `${base}|${n}` }
  })
}

// The entries known, by type and then amount, so a long statement isn't checked
// against every entry one line at a time.
function indexKnown(known) {
  const index = new Map()
  for (const entry of known) {
    if (entry.type !== 'expense' && entry.type !== 'income') continue
    const bucket = `${entry.type}|${centsOf(entry)}`
    if (!index.has(bucket)) index.set(bucket, [])
    index.get(bucket).push(entry)
  }
  return index
}

//
// What's already known about a statement line (`kind` is 'expense' for money out
// and 'income' for money in):
//   queued    it's already a card in the list
//   logged    an entry of the same amount on the same day, to something named
//             much like it, is already there
//   done      a card made from this line was saved (`done`: its keys), which
//             still says so when the entry was given another date or name
//   left-out  it was left out of an earlier import
//   maybe     an entry of the same amount a few days either side, to anyone
//   new       none of those
// `maybe` and `logged` carry the entry they matched. Each is information for the
// person, who can still choose the line.
//
export function classifyLines(
  lines,
  kind,
  { known = [], queued = new Set(), leftOut = new Set(), done = new Set() },
) {
  const index = indexKnown(known)
  const type = kind === 'income' ? 'income' : 'expense'
  return lines.map((line) => {
    if (queued.has(line.key)) return { line, status: 'queued' }
    const sameAmount = index.get(`${type}|${line.cents}`) ?? []
    const exact = sameAmount.find(
      (entry) =>
        entry.fields.date === line.date &&
        similarity(line.description, nameOf(entry)) >= SAME_PLACE,
    )
    if (exact) return { line, status: 'logged', match: exact }
    if (done.has(line.key)) return { line, status: 'done' }
    if (leftOut.has(line.key)) return { line, status: 'left-out' }
    const near = sameAmount.find((entry) => daysBetween(line.date, entry.fields.date) <= DAY_NEAR)
    if (near) return { line, status: 'maybe', match: near }
    return { line, status: 'new' }
  })
}

//
// The keys of the rows (statement lines or log rows) still to be decided about:
// not on the list, logged or left out already, and not picked now. What "I've
// been through the rest" leaves out, and what it says the number of.
//
export function undecided(rows, picked) {
  return rows
    .filter((r) => r.status === 'new' || r.status === 'maybe')
    .map((r) => (r.line ?? r.trip).key)
    .filter((key) => !picked.has(key))
}

// --- building cards ---------------------------------------------------------------------

const amountText = (cents) => (cents / 100).toFixed(2)

// What a statement line says about itself, for the entry's Notes: where it came
// from, in the bank's own words, so the entry can be traced back to the line.
export const statementNote = (name, description) =>
  `From the statement “${name}”${description ? `: ${description}` : ''}`

//
// A card for a statement line. Money out is an expense and money in is income.
// The date is the statement's own and so is certain; the person is asked for
// everything else (category and the rest) unless history supplies it later.
//
export function cardFromLine({ line, businessId, statement, paymentId, id, order, now }) {
  const kind = line.direction === 'in' ? 'income' : 'expense'
  const note = statementNote(statement, line.description)
  const name = vendorFromDescription(line.description)
  return {
    id,
    businessId,
    kind,
    order,
    createdAt: now,
    origin: { type: 'statement', name: statement, line: line.line, key: line.key },
    data:
      kind === 'income'
        ? {
            amount: amountText(line.cents),
            payer: name,
            date: line.date,
            dateTouched: true,
            notes: note,
          }
        : {
            amount: amountText(line.cents),
            vendor: name,
            category: '',
            paymentMethod: paymentId,
            date: line.date,
            dateTouched: true,
            notes: note,
          },
    files: [],
  }
}

// A card for a receipt file (already prepared for attaching). `camera` says it
// was photographed from inside Bizlog.
export function cardFromFile({ file, original, businessId, id, order, now, camera = false }) {
  // The date comes from the file only when that says something (see
  // dateFromFile); otherwise it's left for the person, who has the receipt.
  const guess = dateFromFile(original, new Date(now))
  return {
    id,
    businessId,
    kind: 'expense',
    order,
    createdAt: now,
    origin: {
      type: 'file',
      name: original.name,
      size: original.size,
      lastModified: original.lastModified,
      dateGuess: guess,
      ...(camera ? { camera: true } : {}),
    },
    data: { date: guess, dateTouched: true, category: '' },
    files: [file],
  }
}

// Whether a card's picture was taken from inside Bizlog, and so may be saved
// nowhere else: a phone often keeps such a photo out of its gallery. What's said
// before a card is thrown away must not promise an original then.
export const takenHere = (card) => Boolean(card.origin.camera || card.receipt?.card.origin.camera)

// What's said about where a card came from, at the top of its form.
export function describeOrigin(card) {
  const o = card.origin
  if (o.type === 'statement' && card.receipt) {
    return `From the statement “${o.name}”, line ${o.line}, with the receipt “${card.receipt.card.origin.name}”.`
  }
  if (o.type === 'statement') return `From the statement “${o.name}”, line ${o.line}.`
  if (o.type === 'trips') return `From the trip log “${o.name}”, line ${o.line}.`
  if (o.type === 'repeat') {
    return `${o.label}. A pattern isn’t a record: keep this one only if you made the drive on this date.`
  }
  if (!card.data.date) return `From ${o.name}. Enter the date the receipt shows.`
  return card.data.date === o.dateGuess
    ? `From ${o.name}. The date is the file’s, so check it against the receipt.`
    : `From ${o.name}.`
}

// --- trips ------------------------------------------------------------------------------

const roundMiles = (miles) => Math.max(0.1, Math.round(Number(miles) * 10) / 10)

// How alike two routes are, in the direction driven, or null when either has no
// ends to compare (a mileage log with no from and to).
function routeAlike(a, b) {
  if (!a.from || !a.to || !b.from || !b.to) return null
  return Math.min(similarity(a.from, b.from), similarity(a.to, b.to))
}

//
// Gives each row of a mileage log a key that says which row it is, so the same
// row in a second export that overlaps the first is recognised: its date,
// distance and ends, and which of several identical rows it is (two identical
// drives on one day are two rows).
//
export function tripKeys(trips) {
  const seen = new Map()
  return trips.map((trip) => {
    const base = `${trip.date}|${roundMiles(trip.miles)}|${normalizeText(trip.from)}|${normalizeText(trip.to)}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...trip, key: `${base}|${n}` }
  })
}

//
// What's already known about each trip (see classifyLines, which this is the
// trip version of):
//   queued    it's already a card in the list
//   logged    a trip on the same day, of the same distance and over much the same
//             route (or with no route to compare), is already there
//   left-out  it was left out of an earlier import
//   maybe     a trip that day of about the same distance or over the same route
//   new       none of those
// `known` is the entries known (see known-entries.js); a card on the list can be
// passed among them marked `listed: true`, and counts as queued.
//
export function classifyTrips(trips, { known = [], queued = new Set(), leftOut = new Set() }) {
  const byDay = new Map()
  for (const entry of known) {
    if (entry.type !== 'mileage') continue
    if (!byDay.has(entry.fields.date)) byDay.set(entry.fields.date, [])
    byDay.get(entry.fields.date).push(entry)
  }
  return trips.map((trip) => {
    if (queued.has(trip.key)) return { trip, status: 'queued' }
    const sameDay = byDay.get(trip.date) ?? []
    const miles = roundMiles(trip.miles)
    const exact = sameDay.find((e) => {
      const route = routeAlike(trip, e.fields)
      return (
        Math.abs(Number(e.fields.miles) - miles) <= 0.1 && (route === null || route >= SAME_PLACE)
      )
    })
    if (exact) return { trip, status: exact.listed ? 'queued' : 'logged', match: exact }
    if (leftOut.has(trip.key)) return { trip, status: 'left-out' }
    const near = sameDay.find((e) => {
      const route = routeAlike(trip, e.fields)
      const close = Math.abs(Number(e.fields.miles) - miles) <= Math.max(0.5, miles * 0.1)
      return close || (route ?? 0) >= SAME_PLACE
    })
    if (near) return { trip, status: near.listed ? 'queued' : 'maybe', match: near }
    return { trip, status: 'new' }
  })
}

// A card for a row of a mileage log. The miles are the file's (kilometres
// already converted); the rate comes from the date, in the form, as it does for
// any trip. What the file doesn't have starts empty.
export function cardFromTrip({ trip, businessId, name, id, order, now }) {
  const data = {
    date: trip.date,
    dateTouched: true,
    from: trip.from,
    to: trip.to,
    purpose: trip.purpose,
    miles: String(roundMiles(trip.miles)),
    // The miles are the file's and stay so, whatever readings are entered.
    milesTouched: true,
    notes: `From the trip log “${name}”`,
  }
  if (trip.vehicle) data.vehicle = trip.vehicle
  if (trip.odometerStart !== '' && trip.odometerStart !== undefined) {
    data.odometerStart = trip.odometerStart
  }
  if (trip.odometerEnd !== '' && trip.odometerEnd !== undefined) data.odometerEnd = trip.odometerEnd
  return {
    id,
    businessId,
    kind: 'mileage',
    order,
    createdAt: now,
    origin: { type: 'trips', name, line: trip.line, key: trip.key },
    data,
    files: [],
  }
}

// A card for one date of a drive made again and again. `template` is { from, to,
// purpose, miles, vehicle }; `label` says what the pattern was.
export function cardFromRepeat({ date, template, label, businessId, id, order, now }) {
  const data = {
    date,
    dateTouched: true,
    from: template.from,
    to: template.to,
    purpose: template.purpose,
    miles: String(roundMiles(template.miles)),
    milesTouched: true,
  }
  if (template.vehicle) data.vehicle = template.vehicle
  return {
    id,
    businessId,
    kind: 'mileage',
    order,
    createdAt: now,
    origin: { type: 'repeat', label },
    data,
    files: [],
  }
}

//
// How the same route was last logged: its business purpose and the car. From the
// most recently logged trip over much the same route, in the same direction.
// Null when there's none, or it has neither.
//
export function suggestForTrip(route, known) {
  if (!route.from || !route.to) return null
  const entry = known
    .filter((e) => e.type === 'mileage' && (routeAlike(route, e.fields) ?? 0) >= MATCH)
    .sort(
      (a, b) =>
        String(b.loggedAt ?? '').localeCompare(String(a.loggedAt ?? '')) ||
        String(b.fields.date).localeCompare(String(a.fields.date)),
    )[0]
  if (!entry) return null
  const filled = Object.fromEntries(
    Object.entries({ purpose: entry.fields.purpose, vehicle: entry.fields.vehicle }).filter(
      ([, v]) => v,
    ),
  )
  return Object.keys(filled).length === 0 ? null : { entry, ...filled }
}

// What a card is called in the list: the vendor, the payer, or the route.
export function cardTitle(card) {
  const d = card.data
  if (card.kind === 'income') return d.payer || card.origin.name || 'Income'
  if (card.kind === 'mileage') {
    if (d.from && d.to) return `${d.from} → ${d.to}`
    return card.origin.label || card.origin.name || 'Trip'
  }
  return d.vendor || card.origin.name || 'Expense'
}

// --- remembering how something was logged before ------------------------------------------

//
// How the same vendor (or payer) was last logged: its category, how it was paid,
// and its business purpose — or for income its kind and how it was received.
// From the most recently logged of the entries `known` (see known-entries.js) whose
// name is much like `name`. Null when nothing is, or when what it has is empty.
//
export function suggestFromHistory(name, kind, known) {
  const type = kind === 'income' ? 'income' : 'expense'
  const matches = known
    .filter((e) => e.type === type && similarity(name, nameOf(e)) >= MATCH)
    .sort(
      (a, b) =>
        String(b.loggedAt ?? '').localeCompare(String(a.loggedAt ?? '')) ||
        String(b.fields.date).localeCompare(String(a.fields.date)),
    )
  const entry = matches[0]
  if (!entry) return null
  const pick =
    type === 'income'
      ? { kind: entry.fields.kind, receivedVia: entry.fields.receivedVia }
      : {
          category: entry.fields.category,
          paymentMethod: entry.fields.paymentMethod,
          description: entry.fields.description,
        }
  const filled = Object.fromEntries(Object.entries(pick).filter(([, v]) => v))
  return Object.keys(filled).length === 0 ? null : { entry, ...filled }
}

//
// What history would put in a card's form for `name`: { name, values }, with the
// form's own field names (a payment method by its id), or null. `exact` asks
// for the same name (case, punctuation and store numbers aside) rather than one
// much like it — for filling in while the person types, where a near match
// would change things under them.
//
export function historyFill(name, kind, known, { exact = false } = {}) {
  const same = normalizeText(name)
  const pool = exact ? known.filter((e) => normalizeText(nameOf(e)) === same) : known
  const found = suggestFromHistory(name, kind, pool)
  if (!found) return null
  const values = {}
  if (kind === 'income') {
    if (INCOME_KINDS.some((k) => k.id === found.kind)) values.kind = found.kind
    if (found.receivedVia) values.receivedVia = found.receivedVia
  } else {
    if (EXPENSE_CATEGORIES.includes(found.category)) values.category = found.category
    const method = PAYMENT_METHODS.find((m) => m.label === found.paymentMethod)
    if (method) values.paymentMethod = method.id
    if (found.description) values.description = found.description
  }
  if (Object.keys(values).length === 0) return null
  return { name: nameOf(found.entry), values }
}

const FILLED_WORDS = {
  category: 'category',
  paymentMethod: 'how you paid',
  description: 'business purpose',
  kind: 'kind',
  receivedVia: 'how it was received',
}

// Says what history filled in, so it's known not to have been typed. `filled`
// is { name, values }, as from historyFill.
export const historyNote = ({ name, values }) =>
  `Filled in from your earlier entry for ${name}: ${Object.keys(values)
    .map((key) => FILLED_WORDS[key])
    .join(', ')}. Change anything that’s different this time.`

// The vendors (or payers) logged before, each once, the latest first — what the
// name box suggests.
export function knownNames(kind, known) {
  const type = kind === 'income' ? 'income' : 'expense'
  const latest = known
    .filter((e) => e.type === type)
    .sort((a, b) => String(b.loggedAt ?? '').localeCompare(String(a.loggedAt ?? '')))
  const names = new Map()
  for (const entry of latest) {
    const name = String(nameOf(entry) ?? '').trim()
    const key = normalizeText(name)
    if (key && !names.has(key)) names.set(key, name)
  }
  return [...names.values()]
}

//
// Entries that may be the very thing a statement line is about: the same amount
// within a few days, to the same day or to something named at all like it. For
// saying so on the line's card, before anything is typed into it.
//
export function alreadyLogged(card, known) {
  const type = card.kind === 'income' ? 'income' : 'expense'
  const cents = Math.round(Number(card.data.amount) * 100)
  const name = type === 'income' ? card.data.payer : card.data.vendor
  if (!(cents > 0) || !card.data.date) return []
  return known.filter((e) => {
    if (e.type !== type || e.deleting || centsOf(e) !== cents) return false
    const days = daysBetween(card.data.date, e.fields.date)
    return days === 0 || (days <= DAY_NEAR && similarity(name, nameOf(e)) >= SAME_PLACE)
  })
}

// --- walking the list -------------------------------------------------------------------------

//
// The card to open after the one whose place in the list was `afterOrder`: the
// next in order, or the first of the rest when that was the last, or null when
// nothing is left. The card just finished is usually gone from `cards` already,
// which is why this goes by place and not by id. (A card left for later stays
// in the list and comes round again.)
//
export function nextCard(cards, afterOrder) {
  const sorted = [...cards].sort((a, b) => a.order - b.order)
  return sorted.find((c) => c.order > afterOrder) ?? sorted[0] ?? null
}

// --- saying what a pick of files did --------------------------------------------------------------

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

//
// A sentence for what bringing in a pick of files did: how many were added, and
// every kind of file left out and why, so nothing disappears without a word.
//
export function describeIntake(
  { added = 0, repeats = 0, attached = 0, tooBig = 0, notReceipts = 0 },
  limitText,
) {
  const left = []
  if (repeats) left.push(`${plural(repeats, 'file')} already in your list`)
  if (attached) left.push(`${plural(attached, 'file')} already attached to an entry`)
  if (tooBig) left.push(`${plural(tooBig, 'file')} over ${limitText}`)
  if (notReceipts)
    left.push(
      `${plural(notReceipts, 'file')} that ${notReceipts === 1 ? 'isn’t' : 'aren’t'} a photo or PDF`,
    )
  const head = added ? `Added ${plural(added, 'receipt')}.` : 'Nothing added.'
  return left.length ? `${head} Left out: ${left.join(', ')}.` : head
}
