import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

// idb-keyval needs IndexedDB, which Node doesn't have: an in-memory stand-in.
const db = new Map()
mock.module('idb-keyval', {
  exports: {
    createStore: () => 'store',
    get: async (key) => db.get(key),
    set: async (key, value) => {
      if (globalThis.__failWrite?.(key, value)) throw new Error('QuotaExceededError')
      db.set(key, value)
    },
    del: async (key) => db.delete(key),
    entries: async () => [...db.entries()],
  },
})

const {
  addCards,
  catchUpCount,
  clearCards,
  doneKeys,
  getCard,
  markDone,
  leftOutKeys,
  listCards,
  markLeftOut,
  queuedKeys,
  refreshCatchUpCount,
  removeCard,
  unmarkLeftOut,
  updateCard,
} = await import('../src/lib/catch-up-store.js')
const { createCardSaver, pairStored, separateStored } = await import('../src/lib/catch-up-cards.js')

const card = (id, businessId, order, extra = {}) => ({
  id,
  businessId,
  order,
  createdAt: `2026-11-28T00:00:0${order}.000Z`,
  kind: 'expense',
  origin: { type: 'file', name: `${id}.jpg` },
  data: {},
  files: [],
  ...extra,
})
const fromLine = (id, businessId, order, key) =>
  card(id, businessId, order, { origin: { type: 'statement', name: 's.csv', line: order, key } })

test.beforeEach(() => {
  db.clear()
  delete globalThis.__failWrite
})

test('a business’s cards come back in the order they were brought in, and only its own', async () => {
  await addCards([card('c', 'b1', 3), card('a', 'b1', 1), card('x', 'b2', 1), card('b', 'b1', 2)])
  assert.deepEqual(
    (await listCards('b1')).map((c) => c.id),
    ['a', 'b', 'c'],
  )
  assert.deepEqual(
    (await listCards('b2')).map((c) => c.id),
    ['x'],
  )
  assert.deepEqual(await listCards('nobody'), [])
})

test('the count the home screen shows follows the list', async () => {
  await addCards([card('a', 'b1', 1), card('b', 'b1', 2)])
  await refreshCatchUpCount('b1')
  assert.equal(catchUpCount(), 2)
  await removeCard('a')
  await refreshCatchUpCount('b1')
  assert.equal(catchUpCount(), 1)
  await refreshCatchUpCount(null)
  assert.equal(catchUpCount(), 0)
})

test('a card that is changed keeps its other fields, and one that is gone is not brought back', async () => {
  await addCards([card('a', 'b1', 1, { data: { vendor: 'X', amount: '5.00' } })])
  const next = await updateCard('a', { data: { vendor: 'Y', amount: '5.00' } })
  assert.equal(next.data.vendor, 'Y')
  assert.equal(next.businessId, 'b1')
  await removeCard('a')
  assert.equal(await updateCard('a', { data: { vendor: 'Z' } }), null)
  assert.equal(await getCard('a'), undefined)
})

test('storage that fills up part-way keeps what went in and says how far it got', async () => {
  globalThis.__failWrite = (key) => key === 'card:c'
  await assert.rejects(
    addCards([card('a', 'b1', 1), card('b', 'b1', 2), card('c', 'b1', 3), card('d', 'b1', 4)]),
    (err) => {
      assert.equal(err.stored, 2)
      assert.match(err.message, /Kept 2 of 4/)
      assert.match(err.message, /QuotaExceeded/)
      return true
    },
  )
  assert.deepEqual(
    (await listCards('b1')).map((c) => c.id),
    ['a', 'b'],
  )
})

test('storage that is full from the start says nothing was kept', async () => {
  globalThis.__failWrite = () => true
  await assert.rejects(addCards([card('a', 'b1', 1)]), (err) => {
    assert.equal(err.stored, 0)
    assert.match(err.message, /Couldn’t keep these/)
    return true
  })
})

test('removing a statement line as not business remembers it; removing anything else does not', async () => {
  await addCards([fromLine('a', 'b1', 1, 'k1'), card('r', 'b1', 2), fromLine('c', 'b1', 3, 'k3')])
  assert.equal((await removeCard('a', { leftOut: true })).id, 'a')
  assert.equal((await removeCard('r', { leftOut: true })).id, 'r') // a photo has no line to remember
  assert.equal((await removeCard('c')).id, 'c') // removed with no choice made about the line
  assert.deepEqual([...(await leftOutKeys('b1'))], ['k1'])
  assert.deepEqual([...(await leftOutKeys('b2'))], [])
  assert.equal(await removeCard('nothing'), null)
})

test('lines in the list are queued, and stop being queued when they are', async () => {
  await addCards([fromLine('a', 'b1', 1, 'k1'), card('r', 'b1', 2), fromLine('x', 'b2', 1, 'kx')])
  assert.deepEqual([...(await queuedKeys('b1'))], ['k1'])
  await removeCard('a')
  assert.deepEqual([...(await queuedKeys('b1'))], [])
})

test('lines can be marked left out in bulk, and taken back', async () => {
  await markLeftOut('b1', ['k1', 'k2', 'k3'])
  await markLeftOut('b2', ['other'])
  assert.deepEqual([...(await leftOutKeys('b1'))].sort(), ['k1', 'k2', 'k3'])
  await unmarkLeftOut('b1', ['k2'])
  assert.deepEqual([...(await leftOutKeys('b1'))].sort(), ['k1', 'k3'])
  assert.deepEqual([...(await leftOutKeys('b2'))], ['other'])
})

test('emptying the list takes the business’s cards and nothing else', async () => {
  await addCards([card('a', 'b1', 1), card('b', 'b1', 2), card('x', 'b2', 1)])
  await markLeftOut('b1', ['k1'])
  assert.equal(await clearCards('b1'), 2)
  assert.deepEqual(await listCards('b1'), [])
  assert.equal((await listCards('b2')).length, 1)
  // What was left out stays left out: that was a separate choice.
  assert.deepEqual([...(await leftOutKeys('b1'))], ['k1'])
})

test('a row of a mileage log is remembered and queued like a statement line', async () => {
  const row = (id, order, key) =>
    card(id, 'b1', order, {
      kind: 'mileage',
      origin: { type: 'trips', name: 't.csv', line: order, key },
    })
  await addCards([
    row('a', 1, 'k1'),
    row('b', 2, 'k2'),
    card('r', 'b1', 3, { kind: 'mileage', origin: { type: 'repeat', label: 'Every Tuesday' } }),
  ])
  assert.deepEqual([...(await queuedKeys('b1'))].sort(), ['k1', 'k2'])
  await removeCard('a', { leftOut: true })
  await removeCard('r', { leftOut: true }) // a repeated drive has no key to remember
  assert.deepEqual([...(await leftOutKeys('b1'))], ['k1'])
})

// --- pairing ---------------------------------------------------------------------------

const receipt = card('r', 'b1', 1, { data: { date: '', category: '' } })
const line = card('l', 'b1', 5, {
  origin: { type: 'statement', name: 's.csv', line: 2, key: 'k', dateGuess: '' },
  data: { amount: '5.00', date: '2026-03-04' },
})

test('pairing leaves one card, with the line still queued, and separating gives back two', async () => {
  await addCards([receipt, line])
  const merged = await pairStored('r', 'l', { order: 1 })
  assert.equal(merged.id, 'l')
  assert.deepEqual(
    (await listCards('b1')).map((c) => c.id),
    ['l'],
  )
  assert.deepEqual([...(await queuedKeys('b1'))], ['k'])
  await separateStored('l')
  assert.deepEqual(
    (await listCards('b1')).map((c) => [c.id, c.order]),
    [
      ['r', 1],
      ['l', 5],
    ],
  )
  assert.equal(await separateStored('l'), null)
  assert.equal(await pairStored('gone', 'l', { order: 1 }), null)
})

test('a pairing that can’t be written loses neither card', async () => {
  await addCards([receipt, line])
  globalThis.__failWrite = (key) => key === 'card:l'
  await assert.rejects(pairStored('r', 'l', { order: 1 }))
  assert.equal((await listCards('b1')).length, 2)
})

test('a line that was logged is remembered, apart from lines left out', async () => {
  await markDone('b1', 'k1')
  await markDone('b2', 'k2')
  assert.deepEqual([...(await doneKeys('b1'))], ['k1'])
  assert.deepEqual([...(await leftOutKeys('b1'))], [])
})

// --- keeping a card as it's filled in ---------------------------------------------------

const typedInto = (amount, files = []) => ({ data: { amount }, files })

test('looking at a card writes nothing; typing does', async () => {
  await addCards([card('a', 'b1', 1)])
  const saver = createCardSaver(await getCard('a'))
  saver.save(typedInto(''))
  await saver.flush()
  assert.deepEqual((await getCard('a')).data, {})
  saver.save(typedInto('5'))
  await saver.flush()
  assert.deepEqual((await getCard('a')).data, { amount: '5' })
  // Back to how it opened is a change too, once something has been written.
  saver.save(typedInto(''))
  await saver.flush()
  assert.deepEqual((await getCard('a')).data, { amount: '' })
})

test('it is written a moment after typing, without being asked', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await addCards([card('a', 'b1', 1)])
  const saver = createCardSaver(await getCard('a'))
  saver.save(typedInto(''))
  saver.save(typedInto('12'))
  t.mock.timers.tick(400)
  await saver.flush()
  assert.deepEqual((await getCard('a')).data, { amount: '12' })
})

test('after clear nothing is written, so a removed card stays removed', async () => {
  await addCards([card('a', 'b1', 1)])
  const saver = createCardSaver(await getCard('a'))
  saver.save(typedInto(''))
  saver.save(typedInto('5'))
  await saver.clear()
  await removeCard('a')
  saver.save(typedInto('6'))
  await saver.flush()
  assert.equal(await getCard('a'), undefined)
})

test('files that won’t fit don’t take what was typed with them, and it is said', async () => {
  await addCards([card('a', 'b1', 1)])
  const big = new File([new Uint8Array([1])], 'big.jpg')
  globalThis.__failWrite = (key, value) => value.files?.length > 0
  const errors = []
  const saver = createCardSaver(await getCard('a'), { onError: (e) => errors.push(e.message) })
  saver.save(typedInto(''))
  saver.save(typedInto('5', [big]))
  await saver.flush()
  assert.deepEqual((await getCard('a')).data, { amount: '5' })
  assert.deepEqual((await getCard('a')).files, [])
  assert.deepEqual(errors, ['QuotaExceededError'])
})
