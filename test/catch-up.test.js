import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  alreadyLogged,
  historyFill,
  historyNote,
  knownNames,
  undecided,
  takenHere,
  cardFromFile,
  cardFromLine,
  cardFromRepeat,
  cardFromTrip,
  cardTitle,
  classifyLines,
  classifyTrips,
  dateFromFile,
  describeIntake,
  describeOrigin,
  isReceiptFile,
  isStatementFile,
  lineKeys,
  nextCard,
  statementNote,
  suggestForTrip,
  suggestFromHistory,
  tripKeys,
} from '../src/lib/catch-up.js'
import { catchUpWords } from '../src/lib/modules.js'

const line = (date, cents, description, direction = 'out', n = 1) => ({
  line: n,
  date,
  cents,
  description,
  direction,
})
const expense = (id, date, vendor, amount, extra = {}) => ({
  id,
  type: 'expense',
  loggedAt: `${date}T12:00:00.000Z`,
  fields: { date, vendor, amount, ...extra },
})

// --- dates from files -----------------------------------------------------------------------

const NOW = new Date(2026, 10, 28, 12)
const modified = (y, m, d) => ({ lastModified: new Date(y, m - 1, d, 9).getTime() })

test('a file from a while ago suggests its day; today’s and yesterday’s suggest nothing', () => {
  assert.equal(dateFromFile(modified(2026, 3, 4), NOW), '2026-03-04')
  assert.equal(dateFromFile(modified(2026, 11, 26), NOW), '2026-11-26')
  assert.equal(dateFromFile(modified(2026, 11, 27), NOW), '')
  assert.equal(dateFromFile(modified(2026, 11, 28), NOW), '')
})

test('a file with no usable modified time suggests nothing', () => {
  assert.equal(dateFromFile({}, NOW), '')
  assert.equal(dateFromFile({ lastModified: 0 }, NOW), '')
  assert.equal(dateFromFile({ lastModified: NaN }, NOW), '')
  assert.equal(dateFromFile(null, NOW), '')
})

test('photos and PDFs are receipts, and CSVs are statements', () => {
  assert.equal(isReceiptFile({ name: 'a.jpg', type: 'image/jpeg' }), true)
  assert.equal(isReceiptFile({ name: 'a.heic', type: '' }), true)
  assert.equal(isReceiptFile({ name: 'a.pdf', type: 'application/pdf' }), true)
  assert.equal(isReceiptFile({ name: 'a.zip', type: 'application/zip' }), false)
  assert.equal(isReceiptFile({ name: 'a.csv', type: 'text/csv' }), false)
  assert.equal(isStatementFile({ name: 'march.csv', type: 'text/csv' }), true)
  assert.equal(isStatementFile({ name: 'export', type: 'text/csv' }), true)
  assert.equal(isStatementFile({ name: 'march.CSV', type: '' }), true)
  assert.equal(isStatementFile({ name: 'a.jpg', type: 'image/jpeg' }), false)
})

// --- statement lines -------------------------------------------------------------------------

test('identical lines get different keys, and the same line in another export gets the same key', () => {
  const first = lineKeys([
    line('2026-03-04', 450, 'COFFEE'),
    line('2026-03-04', 450, 'COFFEE'),
    line('2026-03-05', 450, 'COFFEE'),
  ])
  assert.equal(new Set(first.map((l) => l.key)).size, 3)
  const second = lineKeys([line('2026-03-04', 450, 'Coffee'), line('2026-03-04', 450, 'Coffee')])
  assert.equal(second[0].key, first[0].key) // case and punctuation don't matter
  assert.equal(second[1].key, first[1].key)
})

test('the direction is part of the key: a refund is not the purchase it undoes', () => {
  const [a, b] = lineKeys([
    line('2026-03-04', 450, 'SHOP', 'out'),
    line('2026-03-04', 450, 'SHOP', 'in'),
  ])
  assert.notEqual(a.key, b.key)
})

test('a line is new, queued, left out, logged, or maybe — in that order of what the person should know', () => {
  const [a, b, c, d, e] = lineKeys([
    line('2026-03-04', 8417, 'HOME DEPOT #4412'),
    line('2026-03-05', 1000, 'SOMEWHERE ELSE'),
    line('2026-03-06', 2000, 'QUEUED SHOP'),
    line('2026-03-07', 3000, 'LEFT OUT SHOP'),
    line('2026-03-20', 5000, 'NOTHING LIKE IT'),
  ])
  const known = [
    expense('1', '2026-03-04', 'Home Depot', 84.17),
    expense('2', '2026-03-03', 'A Different Vendor', 10.0),
  ]
  const result = classifyLines([a, b, c, d, e], 'expense', {
    known,
    queued: new Set([c.key]),
    leftOut: new Set([d.key]),
  })
  assert.deepEqual(
    result.map((r) => r.status),
    ['logged', 'maybe', 'queued', 'left-out', 'new'],
  )
  assert.equal(result[0].match.id, '1')
  assert.equal(result[1].match.id, '2')
})

test('the same amount on the same day to a different place is only a maybe', () => {
  const [l] = lineKeys([line('2026-03-04', 8417, 'LOWES')])
  const [r] = classifyLines([l], 'expense', {
    known: [expense('1', '2026-03-04', 'Home Depot', 84.17)],
  })
  assert.equal(r.status, 'maybe')
})

test('the same amount more than three days away is nothing', () => {
  const [l] = lineKeys([line('2026-03-10', 8417, 'HOME DEPOT')])
  const [r] = classifyLines([l], 'expense', {
    known: [expense('1', '2026-03-04', 'Home Depot', 84.17)],
  })
  assert.equal(r.status, 'new')
})

test('money in is checked against income, and money out against expenses', () => {
  const [spent, paid] = lineKeys([
    line('2026-03-04', 100000, 'ACME PAYMENT', 'out'),
    line('2026-03-04', 100000, 'ACME PAYMENT', 'in'),
  ])
  const known = [
    {
      id: 'i',
      type: 'income',
      loggedAt: '',
      fields: { date: '2026-03-04', payer: 'Acme', amount: 1000 },
    },
  ]
  assert.equal(classifyLines([spent], 'expense', { known })[0].status, 'new')
  assert.equal(classifyLines([paid], 'income', { known })[0].status, 'logged')
})

test('entries that are neither expenses nor income are ignored', () => {
  const [l] = lineKeys([line('2026-03-04', 1250, 'TRIP')])
  const known = [
    {
      id: 't',
      type: 'mileage',
      loggedAt: '',
      fields: { date: '2026-03-04', miles: 12.5, amount: 12.5 },
    },
  ]
  assert.equal(classifyLines([l], 'expense', { known })[0].status, 'new')
})

// --- cards ----------------------------------------------------------------------------------------

test('a line out becomes an expense card with its own date, a tidied name, and a note of where it came from', () => {
  const [l] = lineKeys([line('2026-03-04', 8417, 'HOME DEPOT #4412', 'out', 6)])
  const card = cardFromLine({
    line: l,
    businessId: 'b1',
    statement: 'march.csv',
    paymentId: 'card',
    id: 'c1',
    order: 1,
    now: '2026-11-28T00:00:00.000Z',
  })
  assert.equal(card.kind, 'expense')
  assert.deepEqual(card.data, {
    amount: '84.17',
    vendor: 'Home Depot #4412',
    // Left for the person (or history) rather than defaulted to something that could be wrong.
    category: '',
    paymentMethod: 'card',
    date: '2026-03-04',
    dateTouched: true,
    notes: 'From the statement “march.csv”: HOME DEPOT #4412',
  })
  assert.deepEqual(card.origin, { type: 'statement', name: 'march.csv', line: 6, key: l.key })
  assert.deepEqual(card.files, [])
})

test('a line in becomes an income card', () => {
  const [l] = lineKeys([line('2026-03-06', 150000, 'ACME CONSULTING PAYMENT', 'in', 8)])
  const card = cardFromLine({
    line: l,
    businessId: 'b1',
    statement: 'march.csv',
    paymentId: 'card',
    id: 'c2',
    order: 2,
    now: '',
  })
  assert.equal(card.kind, 'income')
  assert.equal(card.data.amount, '1500.00')
  assert.equal(card.data.payer, 'Acme Consulting Payment')
  assert.equal(card.data.vendor, undefined)
})

test('cents are written as dollars without rounding error', () => {
  const [l] = lineKeys([line('2026-03-04', 29, 'X')])
  const card = cardFromLine({
    line: l,
    businessId: 'b',
    statement: 's',
    paymentId: 'card',
    id: 'c',
    order: 0,
    now: '',
  })
  assert.equal(card.data.amount, '0.29')
})

test('a statement note with no description is still a note', () => {
  assert.equal(statementNote('a.csv', ''), 'From the statement “a.csv”')
})

test('a receipt card holds its file, and a date only when the file says something', () => {
  const file = { name: 'IMG_1.jpg' }
  const old = { name: 'IMG_1.jpg', size: 10, ...modified(2026, 3, 4) }
  const card = cardFromFile({
    file,
    original: old,
    businessId: 'b',
    id: 'c',
    order: 1,
    now: NOW.toISOString(),
  })
  assert.equal(card.data.date, '2026-03-04')
  assert.equal(card.data.category, '')
  assert.deepEqual(card.files, [file])
  assert.equal(card.origin.dateGuess, '2026-03-04')

  const fresh = { name: 'IMG_2.jpg', size: 10, ...modified(2026, 11, 28) }
  assert.equal(
    cardFromFile({
      file,
      original: fresh,
      businessId: 'b',
      id: 'c',
      order: 1,
      now: NOW.toISOString(),
    }).data.date,
    '',
  )
})

test('a card says where it came from, and whether its date is a guess', () => {
  const [l] = lineKeys([line('2026-03-04', 100, 'X', 'out', 12)])
  const fromLine = cardFromLine({
    line: l,
    businessId: 'b',
    statement: 'march.csv',
    paymentId: 'card',
    id: 'c',
    order: 0,
    now: '',
  })
  assert.equal(describeOrigin(fromLine), 'From the statement “march.csv”, line 12.')

  const old = { name: 'IMG_1.jpg', size: 10, ...modified(2026, 3, 4) }
  const card = cardFromFile({
    file: {},
    original: old,
    businessId: 'b',
    id: 'c',
    order: 1,
    now: NOW.toISOString(),
  })
  assert.match(describeOrigin(card), /date is the file’s/)
  card.data.date = '2026-03-09' // the person corrected it
  assert.equal(describeOrigin(card), 'From IMG_1.jpg.')
  card.data.date = ''
  assert.match(describeOrigin(card), /Enter the date/)
})

// --- history ------------------------------------------------------------------------------------------

test('a vendor is logged the way it was last time, from the newest entry', () => {
  const known = [
    expense('1', '2026-01-10', 'Home Depot', 10, {
      category: 'Supplies',
      paymentMethod: 'Card',
      description: 'old job',
    }),
    expense('2', '2026-02-10', 'The Home Depot #12', 20, {
      category: 'Repairs & maintenance',
      paymentMethod: 'Cash',
      description: 'fence repair',
    }),
    expense('3', '2026-02-11', 'Staples', 5, { category: 'Office expense' }),
  ]
  const s = suggestFromHistory('HOME DEPOT', 'expense', known)
  assert.equal(s.entry.id, '2')
  assert.equal(s.category, 'Repairs & maintenance')
  assert.equal(s.paymentMethod, 'Cash')
  assert.equal(s.description, 'fence repair')
})

test('a vendor never seen before has no history, and empty fields are not suggested', () => {
  const known = [expense('1', '2026-01-10', 'Staples', 5, { category: '', description: '' })]
  assert.equal(suggestFromHistory('Home Depot', 'expense', known), null)
  assert.equal(suggestFromHistory('Staples', 'expense', known), null)
  const withCategory = [
    expense('1', '2026-01-10', 'Staples', 5, { category: 'Office expense', description: '' }),
  ]
  assert.deepEqual(Object.keys(suggestFromHistory('Staples', 'expense', withCategory)).sort(), [
    'category',
    'entry',
  ])
})

test('income is remembered by its payer, as its kind and how it was received', () => {
  const known = [
    {
      id: 'i',
      type: 'income',
      loggedAt: '2026-01-01T00:00:00Z',
      fields: {
        date: '2026-01-01',
        payer: 'Acme',
        amount: 5,
        kind: 'Client payment',
        receivedVia: 'Bank transfer',
      },
    },
    expense('1', '2026-01-10', 'Acme', 5, { category: 'Supplies' }),
  ]
  const s = suggestFromHistory('ACME', 'income', known)
  assert.equal(s.kind, 'Client payment')
  assert.equal(s.receivedVia, 'Bank transfer')
  assert.equal(s.category, undefined)
})

// --- the list ---------------------------------------------------------------------------------------------

test('after a card comes the next, then round to the first that is left, then nothing', () => {
  const cards = [
    { id: 'c', order: 3 },
    { id: 'a', order: 1 },
    { id: 'b', order: 2 },
  ]
  assert.equal(nextCard(cards, 1).id, 'b')
  assert.equal(nextCard(cards, 2).id, 'c')
  assert.equal(nextCard(cards, 3).id, 'a')
  assert.equal(nextCard([], 1), null)
})

test('a card that is already gone from the list is passed over by its place in it', () => {
  // b (order 2) was just saved and removed: what follows it is c, not the first.
  const cards = [
    { id: 'a', order: 1 },
    { id: 'c', order: 3 },
  ]
  assert.equal(nextCard(cards, 2).id, 'c')
  // The last card was saved: round to the start.
  assert.equal(nextCard(cards, 3).id, 'a')
})

test('a pick of files is described, with everything left out accounted for', () => {
  assert.equal(describeIntake({ added: 18 }, '25 MB'), 'Added 18 receipts.')
  assert.equal(describeIntake({ added: 1 }, '25 MB'), 'Added 1 receipt.')
  assert.equal(
    describeIntake({ added: 3, repeats: 2, attached: 1, tooBig: 1, notReceipts: 4 }, '25 MB'),
    'Added 3 receipts. Left out: 2 files already in your list, 1 file already attached to an entry, 1 file over 25 MB, 4 files that aren’t a photo or PDF.',
  )
  assert.equal(describeIntake({}, '25 MB'), 'Nothing added.')
  assert.equal(
    describeIntake({ notReceipts: 1 }, '25 MB'),
    'Nothing added. Left out: 1 file that isn’t a photo or PDF.',
  )
})

// --- trips ----------------------------------------------------------------------------------------

const trip = (date, miles, from = 'Home', to = 'Client site', n = 1, extra = {}) => ({
  line: n,
  date,
  from,
  to,
  miles,
  purpose: '',
  vehicle: '',
  odometerStart: '',
  odometerEnd: '',
  ...extra,
})
const logged = (id, date, from, to, miles, extra = {}) => ({
  id,
  type: 'mileage',
  loggedAt: `${date}T12:00:00.000Z`,
  fields: { date, from, to, miles, ...extra },
})

test('identical drives get different keys; the same row in another export gets the same key', () => {
  const first = tripKeys([
    trip('2026-03-04', 12.5),
    trip('2026-03-04', 12.5),
    trip('2026-03-05', 12.5),
  ])
  assert.equal(new Set(first.map((t) => t.key)).size, 3)
  const second = tripKeys([
    trip('2026-03-04', 12.5, 'home', 'CLIENT SITE'),
    trip('2026-03-04', 12.5, 'home', 'client site'),
  ])
  assert.equal(second[0].key, first[0].key)
  assert.equal(second[1].key, first[1].key)
})

test('a trip is new, queued, left out, logged, or maybe', () => {
  const [a, b, c, d, e] = tripKeys([
    trip('2026-03-04', 12.5), // logged
    trip('2026-03-05', 8, 'Shop', 'Depot'), // a different route, about the same distance that day: maybe
    trip('2026-03-06', 3), // queued
    trip('2026-03-07', 4), // left out
    trip('2026-03-20', 9), // nothing
  ])
  const known = [
    logged('1', '2026-03-04', 'Home', 'Client site', 12.5),
    logged('2', '2026-03-05', 'Home', 'Office', 8.2),
  ]
  const r = classifyTrips([a, b, c, d, e], {
    known,
    queued: new Set([c.key]),
    leftOut: new Set([d.key]),
  })
  assert.deepEqual(
    r.map((x) => x.status),
    ['logged', 'maybe', 'queued', 'left-out', 'new'],
  )
  assert.equal(r[0].match.id, '1')
})

test('a route the other way round is not the same trip, but the same distance that day is a maybe', () => {
  const [t] = tripKeys([trip('2026-03-04', 12.5, 'Client site', 'Home')])
  const [r] = classifyTrips([t], {
    known: [logged('1', '2026-03-04', 'Home', 'Client site', 12.5)],
  })
  assert.equal(r.status, 'maybe')
})

test('a log with no route to compare is matched on the day and the distance', () => {
  const [t] = tripKeys([trip('2026-03-04', 12.5, '', '')])
  const [r] = classifyTrips([t], {
    known: [logged('1', '2026-03-04', 'Home', 'Client site', 12.5)],
  })
  assert.equal(r.status, 'logged')
  const [far] = tripKeys([trip('2026-03-04', 40, '', '')])
  assert.equal(
    classifyTrips([far], { known: [logged('1', '2026-03-04', 'Home', 'Client site', 12.5)] })[0]
      .status,
    'new',
  )
})

test('a trip already on the list as a card counts as queued, not as logged', () => {
  const [t] = tripKeys([trip('2026-03-04', 12.5)])
  const listed = { ...logged('card1', '2026-03-04', 'Home', 'Client site', 12.5), listed: true }
  assert.equal(classifyTrips([t], { known: [listed] })[0].status, 'queued')
})

test('entries that are not trips are ignored when checking trips', () => {
  const [t] = tripKeys([trip('2026-03-04', 12.5)])
  const known = [
    {
      id: 'e',
      type: 'expense',
      loggedAt: '',
      fields: { date: '2026-03-04', vendor: 'x', amount: 12.5 },
    },
  ]
  assert.equal(classifyTrips([t], { known })[0].status, 'new')
})

test('a row of a mileage log becomes a trip card with the file’s own miles and a note of where from', () => {
  const [t] = tripKeys([
    trip('2026-03-04', 12.34, 'Home', 'Client site', 7, {
      purpose: 'Site visit',
      vehicle: 'CR-V',
      odometerStart: '45000',
      odometerEnd: '45012.3',
    }),
  ])
  const card = cardFromTrip({
    trip: t,
    businessId: 'b',
    name: 'log.csv',
    id: 'c',
    order: 2,
    now: 'x',
  })
  assert.equal(card.kind, 'mileage')
  assert.deepEqual(card.data, {
    date: '2026-03-04',
    dateTouched: true,
    from: 'Home',
    to: 'Client site',
    purpose: 'Site visit',
    miles: '12.3', // to a tenth, which is what the form holds
    milesTouched: true,
    notes: 'From the trip log “log.csv”',
    vehicle: 'CR-V',
    odometerStart: '45000',
    odometerEnd: '45012.3',
  })
  assert.deepEqual(card.origin, { type: 'trips', name: 'log.csv', line: 7, key: t.key })
})

test('what a log row lacks is left off the card, so the form’s own defaults apply', () => {
  const [t] = tripKeys([trip('2026-03-04', 0.04)])
  const card = cardFromTrip({
    trip: t,
    businessId: 'b',
    name: 'log.csv',
    id: 'c',
    order: 1,
    now: '',
  })
  assert.equal(card.data.vehicle, undefined)
  assert.equal(card.data.odometerStart, undefined)
  assert.equal(card.data.miles, '0.1') // never rounded down to nothing
})

test('each date of a repeated drive becomes a card that says it is a pattern, not a record', () => {
  const card = cardFromRepeat({
    date: '2026-03-10',
    template: { from: 'Home', to: 'Client', purpose: 'Weekly visit', miles: 14.25, vehicle: '' },
    label: 'Every Tuesday',
    businessId: 'b',
    id: 'c',
    order: 1,
    now: '',
  })
  assert.equal(card.kind, 'mileage')
  assert.equal(card.data.miles, '14.3')
  assert.equal(card.data.vehicle, undefined)
  assert.deepEqual(card.origin, { type: 'repeat', label: 'Every Tuesday' })
  assert.match(describeOrigin(card), /Every Tuesday\. A pattern isn’t a record/)
  assert.equal(card.origin.key, undefined)
})

test('a log row says where it came from', () => {
  const [t] = tripKeys([trip('2026-03-04', 5, 'A', 'B', 9)])
  const card = cardFromTrip({
    trip: t,
    businessId: 'b',
    name: 'log.csv',
    id: 'c',
    order: 1,
    now: '',
  })
  assert.equal(describeOrigin(card), 'From the trip log “log.csv”, line 9.')
})

test('a route is logged the way it was last time: its purpose and its car', () => {
  const known = [
    logged('1', '2026-01-10', 'Home', 'Client site', 12, { purpose: 'old', vehicle: 'Truck' }),
    logged('2', '2026-02-10', 'home', 'The Client Site', 12, {
      purpose: 'Weekly visit',
      vehicle: 'CR-V',
    }),
    logged('3', '2026-02-11', 'Client site', 'Home', 12, { purpose: 'return' }),
  ]
  const s = suggestForTrip({ from: 'Home', to: 'Client site' }, known)
  assert.equal(s.entry.id, '2')
  assert.equal(s.purpose, 'Weekly visit')
  assert.equal(s.vehicle, 'CR-V')
  assert.equal(suggestForTrip({ from: 'Home', to: 'Somewhere else' }, known), null)
  assert.equal(suggestForTrip({ from: '', to: '' }, known), null)
  assert.equal(
    suggestForTrip({ from: 'A', to: 'B' }, [logged('4', '2026-02-11', 'A', 'B', 3)]),
    null,
  )
})

test('a card is called by its vendor, its payer or its route', () => {
  assert.equal(
    cardTitle({ kind: 'expense', data: { vendor: 'Staples' }, origin: { name: 'a.jpg' } }),
    'Staples',
  )
  assert.equal(cardTitle({ kind: 'expense', data: {}, origin: { name: 'a.jpg' } }), 'a.jpg')
  assert.equal(cardTitle({ kind: 'income', data: { payer: 'Acme' }, origin: {} }), 'Acme')
  assert.equal(
    cardTitle({ kind: 'mileage', data: { from: 'Home', to: 'Client' }, origin: {} }),
    'Home → Client',
  )
  assert.equal(
    cardTitle({ kind: 'mileage', data: {}, origin: { label: 'Every Tuesday' } }),
    'Every Tuesday',
  )
})

// --- filling in from history ------------------------------------------------------------

const past = [
  expense('1', '2026-01-05', 'Home Depot', 10, {
    category: 'Supplies',
    paymentMethod: 'Cash',
    description: 'lumber',
  }),
  expense('2', '2026-02-05', 'Staples', 10, { category: 'No such category' }),
  expense('3', '2026-03-05', 'HOME DEPOT #4412', 10, { category: 'Repairs & maintenance' }),
]

test('history fills a form in the form’s own terms, from the latest entry', () => {
  assert.deepEqual(historyFill('Home Depot', 'expense', past.slice(0, 1)), {
    name: 'Home Depot',
    values: { category: 'Supplies', paymentMethod: 'cash', description: 'lumber' },
  })
  assert.deepEqual(historyFill('Home Depot', 'expense', past).values, {
    category: 'Repairs & maintenance',
  })
  assert.equal(historyFill('Staples', 'expense', past), null, 'nothing usable to fill')
  assert.equal(historyFill('', 'expense', past), null)
})

test('while typing, only the same name fills, whatever its case or store number', () => {
  assert.equal(historyFill('Home', 'expense', past, { exact: true }), null)
  assert.equal(
    historyFill('home depot', 'expense', past, { exact: true }).values.category,
    'Repairs & maintenance',
  )
  assert.equal(historyFill('Home Depo', 'expense', past, { exact: true }), null)
})

test('income is filled with its kind and how it arrived', () => {
  const paid = {
    type: 'income',
    loggedAt: 't',
    fields: { payer: 'Acme', kind: 'nonsense', receivedVia: 'Check' },
  }
  assert.deepEqual(historyFill('Acme', 'income', [paid]).values, { receivedVia: 'Check' })
  assert.equal(
    historyNote({ name: 'Acme', values: { receivedVia: 'Check' } }),
    'Filled in from your earlier entry for Acme: how it was received. Change anything that’s different this time.',
  )
})

test('the names to suggest are each once, the latest first', () => {
  assert.deepEqual(knownNames('expense', past), ['HOME DEPOT #4412', 'Staples'])
  assert.deepEqual(knownNames('income', past), [])
})

test('a line’s card says when what it’s about may be logged already', () => {
  const card = (data) => ({ kind: 'expense', data: { amount: '10.00', ...data } })
  const ids = (c) => alreadyLogged(c, past).map((e) => e.id)
  assert.deepEqual(ids(card({ date: '2026-01-05', vendor: 'Anyone' })), ['1'], 'the same day')
  assert.deepEqual(ids(card({ date: '2026-01-07', vendor: 'Home Depot' })), ['1'])
  assert.deepEqual(ids(card({ date: '2026-01-07', vendor: 'Anyone' })), [])
  assert.deepEqual(ids(card({ date: '2026-01-20', vendor: 'Home Depot' })), [])
  assert.deepEqual(ids(card({ date: '', vendor: 'Home Depot' })), [])
  assert.deepEqual(
    alreadyLogged(card({ date: '2026-01-05' }), [{ ...past[0], deleting: true }]),
    [],
  )
})

test('a line logged from before is said to be, and what is undecided leaves it out', () => {
  const lines = lineKeys([
    line('2026-03-04', 100, 'A'),
    line('2026-03-04', 200, 'B'),
    line('2026-03-04', 300, 'C'),
    line('2026-03-04', 400, 'D'),
  ])
  const rows = classifyLines(lines, 'expense', {
    done: new Set([lines[0].key]),
    leftOut: new Set([lines[1].key]),
  })
  assert.deepEqual(
    rows.map((r) => r.status),
    ['done', 'left-out', 'new', 'new'],
  )
  assert.deepEqual(undecided(rows, new Set([lines[3].key])), [lines[2].key])
  const trips = [
    { status: 'maybe', trip: { key: 't1' } },
    { status: 'queued', trip: { key: 't2' } },
  ]
  assert.deepEqual(undecided(trips, new Set()), ['t1'])
})

test('the words name only what the business tracks', () => {
  const invite = (modules) => catchUpWords(modules).invite
  assert.equal(invite(['expenses']), 'Catching up on older receipts or a statement?')
  assert.equal(invite(['mileage']), 'Catching up on older trips?')
  assert.equal(invite(['income']), 'Catching up on an older statement?')
  assert.equal(invite(['income', 'mileage']), 'Catching up on an older statement or older trips?')
  assert.equal(
    invite(['expenses', 'income', 'mileage']),
    'Catching up on older receipts, a statement or trips?',
  )
  assert.equal(catchUpWords(['mileage']).empty, 'Your list is empty. Add trips above to start.')
})

test('a picture taken from inside Bizlog is known to have, maybe, no other copy', () => {
  const made = (camera) =>
    cardFromFile({
      file: {},
      original: { name: 'a.jpg', size: 1, lastModified: 0 },
      businessId: 'b',
      id: 'c',
      order: 1,
      now: '2026-03-04T10:00:00.000Z',
      camera,
    })
  assert.equal(takenHere(made(true)), true)
  assert.equal(takenHere(made(false)), false)
  const matched = { origin: { type: 'statement' }, receipt: { card: made(true) } }
  assert.equal(takenHere(matched), true)
  assert.equal(takenHere({ origin: { type: 'statement' } }), false)
})
