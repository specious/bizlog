import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canTakeReceipt,
  isReceiptCard,
  joinNotes,
  pairCards,
  rankCandidates,
  receiptMatches,
  separateCards,
  withLine,
} from '../src/lib/pairing.js'

const photo = new File([new Uint8Array([1, 2, 3])], 'IMG_1.jpg', { type: 'image/jpeg' })
const receiptCard = (data = {}, extra = {}) => ({
  id: 'r',
  businessId: 'b',
  kind: 'expense',
  order: 2,
  origin: { type: 'file', name: 'IMG_1.jpg', dateGuess: '2026-03-20' },
  data: { date: '2026-03-20', dateTouched: true, category: '', ...data },
  files: [photo],
  ...extra,
})
const lineCard = (data = {}, extra = {}) => ({
  id: 'l',
  businessId: 'b',
  kind: 'expense',
  order: 7,
  origin: { type: 'statement', name: 'card.csv', line: 4, key: 'k' },
  data: {
    amount: '84.17',
    vendor: 'Home Depot',
    category: '',
    paymentMethod: 'card',
    date: '2026-03-06',
    dateTouched: true,
    notes: 'From the statement “card.csv”: HOME DEPOT',
    ...data,
  },
  files: [],
  ...extra,
})

test('which cards can be paired', () => {
  assert.equal(isReceiptCard(receiptCard()), true)
  assert.equal(isReceiptCard(lineCard()), false)
  assert.equal(canTakeReceipt(lineCard()), true)
  assert.equal(canTakeReceipt(receiptCard()), false)
  assert.equal(canTakeReceipt(lineCard({}, { files: [photo] })), false)
  assert.equal(canTakeReceipt(lineCard({}, { kind: 'income' })), false)
  assert.equal(canTakeReceipt(pairCards(receiptCard(), lineCard(), { order: 1 })), false)
})

test('a pair has the line’s facts and the receipt, at the place asked for', () => {
  const merged = pairCards(receiptCard(), lineCard(), { order: 2 })
  assert.equal(merged.id, 'l')
  assert.equal(merged.order, 2)
  assert.equal(merged.origin.key, 'k', 'the line is still known by its key')
  assert.deepEqual(merged.files, [photo])
  assert.equal(merged.data.amount, '84.17')
  assert.equal(merged.data.vendor, 'Home Depot')
  assert.equal(merged.data.date, '2026-03-06', 'a date guessed from the file gives way')
  assert.equal(merged.data.paymentMethod, 'card')
  assert.match(merged.data.notes, /HOME DEPOT/)
})

test('what was typed beside the receipt wins, including a date the person entered', () => {
  const typed = receiptCard({
    amount: '70.00',
    vendor: 'The Home Depot',
    category: 'Supplies',
    paymentMethod: 'cash',
    description: 'lumber',
    date: '2026-03-04',
    notes: 'business share',
  })
  const { data } = pairCards(typed, lineCard(), { order: 1 })
  assert.equal(data.amount, '70.00')
  assert.equal(data.vendor, 'The Home Depot')
  assert.equal(data.category, 'Supplies')
  assert.equal(data.paymentMethod, 'cash')
  assert.equal(data.description, 'lumber')
  assert.equal(data.date, '2026-03-04')
  assert.match(data.notes, /business share · From the statement/)
})

test('separating gives the two cards back', () => {
  const r = receiptCard()
  const l = lineCard()
  const { receipt, line } = separateCards(pairCards(r, l, { order: 2 }))
  assert.deepEqual(receipt, r)
  assert.deepEqual(line, l)
})

test('what was typed or attached after pairing stays with the line', () => {
  const merged = pairCards(receiptCard(), lineCard(), { order: 2 })
  const extra = new File([new Uint8Array([9, 9])], 'more.pdf')
  const edited = {
    ...merged,
    data: { ...merged.data, category: 'Supplies', description: 'lumber' },
    files: [...merged.files, extra],
  }
  const { receipt, line } = separateCards(edited)
  assert.equal(receipt.data.category, '')
  assert.equal(line.data.category, 'Supplies')
  assert.equal(line.data.description, 'lumber')
  assert.equal(line.data.date, '2026-03-06')
  assert.deepEqual(line.files, [extra])
  assert.equal(line.order, 7)
  assert.equal(line.receipt, undefined)
})

test('candidates: the same amount first, then the nearest date, then the list’s order', () => {
  const cards = [
    lineCard({ amount: '10.00', date: '2026-03-20' }, { id: 'near', order: 3 }),
    lineCard({ amount: '84.17', date: '2026-01-01' }, { id: 'same', order: 4 }),
    lineCard({ amount: '10.00', date: '2026-02-01' }, { id: 'far', order: 1 }),
  ]
  const ranked = rankCandidates(cards, { amount: '84.17', date: '2026-03-19' })
  assert.deepEqual(
    ranked.map((c) => [c.card.id, c.sameAmount]),
    [
      ['same', true],
      ['near', false],
      ['far', false],
    ],
  )
  assert.deepEqual(
    rankCandidates(cards, { amount: '', date: '' }).map((c) => c.card.id),
    ['far', 'near', 'same'],
  )
})

const entry = (id, over = {}, extra = {}) => ({
  id,
  type: 'expense',
  hasReceipt: false,
  fields: { date: '2026-03-05', vendor: 'Home Depot', amount: 84.17, ...over },
  ...extra,
})

test('a receipt being saved matches lines and entries of the same amount within a week', () => {
  const fields = { date: '2026-03-04', amount: '84.17', vendor: 'Home Depot' }
  const found = receiptMatches(fields, {
    lines: [
      lineCard(),
      lineCard({ amount: '84.18' }, { id: 'off-by-a-cent' }),
      lineCard({ date: '2026-03-12' }, { id: 'eight-days' }),
      receiptCard({ amount: '84.17' }),
    ],
    entries: [
      entry('a'),
      entry('has-receipt', {}, { hasReceipt: true }),
      entry('going', {}, { deleting: true }),
      entry('disputed', {}, { conflict: true }),
      entry('old', { date: '2026-01-05' }),
      entry('income', {}, { type: 'income' }),
    ],
  })
  assert.deepEqual(
    found.map((m) => m.card?.id ?? m.entry.id),
    ['a', 'l'],
    'the nearer date first',
  )
})

test('the nearer name comes before the nearer date, and no amount matches nothing', () => {
  const fields = { date: '2026-03-04', amount: '84.17', vendor: 'Lowe’s' }
  const found = receiptMatches(fields, {
    entries: [entry('depot', { date: '2026-03-04' }), entry('lowes', { vendor: 'Lowes' })],
  })
  assert.equal(found[0].entry.id, 'lowes')
  assert.deepEqual(
    receiptMatches({ date: '2026-03-04', amount: '' }, { entries: [entry('a')] }),
    [],
  )
})

test('saving a match takes the line’s note, and how it was paid unless chosen', () => {
  const fields = { vendor: '', notes: 'mine', paymentMethod: 'Cash' }
  const taken = withLine(fields, lineCard())
  assert.equal(taken.vendor, 'Home Depot')
  assert.equal(taken.paymentMethod, 'Card')
  assert.match(taken.notes, /^mine · From the statement/)
  assert.equal(withLine(fields, lineCard(), { paymentChosen: true }).paymentMethod, 'Cash')
  assert.equal(joinNotes('a · b', 'b'), 'a · b')
  assert.equal(joinNotes('', 'b'), 'b')
  assert.equal(joinNotes(undefined, undefined), '')
})
