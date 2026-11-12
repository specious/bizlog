import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

// idb-keyval needs IndexedDB, which Node doesn't have: an in-memory stand-in.
const db = new Map()
mock.module('idb-keyval', {
  exports: {
    createStore: () => 'store',
    get: async (key) => db.get(key),
    set: async (key, value) => {
      if (globalThis.__failWrite?.(value)) throw new Error('QuotaExceededError')
      db.set(key, value)
    },
    del: async (key) => db.delete(key),
    entries: async () => [...db.entries()],
  },
})

const { clearDraft, createDraftSaver, isEmptyDraft, latestDraft, loadDraft } =
  await import('../src/lib/drafts.js')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const snapshot = (amount, files = []) => ({
  data: { amount },
  files,
  empty: isEmptyDraft({ amount }, files),
})

test('a draft with nothing typed and nothing attached is empty', () => {
  assert.equal(isEmptyDraft({ amount: '', vendor: '' }), true)
  assert.equal(isEmptyDraft({ amount: '', vendor: 'x' }), false)
  assert.equal(isEmptyDraft({ amount: '' }, [{}]), false)
})

test('typing is written a moment later, and only the last state', async () => {
  db.clear()
  const saver = createDraftSaver('b1', 'expense')
  saver.save(snapshot('1'))
  saver.save(snapshot('12'))
  saver.save(snapshot('12.5'))
  assert.equal(await loadDraft('b1', 'expense'), null, 'not on every keystroke')
  await wait(500)
  assert.equal((await loadDraft('b1', 'expense')).data.amount, '12.5')
})

test('flush writes at once, for when the page is about to go', async () => {
  db.clear()
  const saver = createDraftSaver('b1', 'trip')
  saver.save(snapshot('7'))
  await saver.flush()
  assert.equal((await loadDraft('b1', 'trip')).data.amount, '7')
})

test('emptying the form removes the draft', async () => {
  db.clear()
  const saver = createDraftSaver('b1', 'expense')
  saver.save(snapshot('5'))
  await saver.flush()
  saver.save(snapshot(''))
  await saver.flush()
  assert.equal(await loadDraft('b1', 'expense'), null)
})

test('saving or discarding clears it, and a late write cannot bring it back', async () => {
  db.clear()
  const saver = createDraftSaver('b1', 'expense')
  saver.save(snapshot('5'))
  await saver.flush()
  saver.save(snapshot('55'))
  await saver.clear()
  await wait(500)
  assert.equal(await loadDraft('b1', 'expense'), null)
  saver.save(snapshot('9'))
  await saver.flush()
  assert.equal(await loadDraft('b1', 'expense'), null, 'cleared stays cleared')
  saver.resume()
  saver.save(snapshot('9'))
  await saver.flush()
  assert.equal((await loadDraft('b1', 'expense')).data.amount, '9')
})

test('when the files will not fit, what was typed is still kept, and says so', async () => {
  db.clear()
  globalThis.__failWrite = (record) => record.files.length > 0
  try {
    const saver = createDraftSaver('b1', 'expense')
    saver.save(snapshot('20', [{ name: 'big.pdf' }]))
    await saver.flush()
    const draft = await loadDraft('b1', 'expense')
    assert.equal(draft.data.amount, '20')
    assert.deepEqual(draft.files, [])
    assert.equal(draft.filesDropped, true)
  } finally {
    delete globalThis.__failWrite
  }
})

test('drafts are per business and per kind of entry', async () => {
  db.clear()
  for (const [b, k, v] of [
    ['b1', 'expense', 'a'],
    ['b1', 'trip', 'b'],
    ['b2', 'expense', 'c'],
  ]) {
    const saver = createDraftSaver(b, k)
    saver.save(snapshot(v))
    await saver.flush()
  }
  assert.equal((await loadDraft('b1', 'trip')).data.amount, 'b')
  assert.equal((await loadDraft('b2', 'expense')).data.amount, 'c')
  await clearDraft('b1', 'expense')
  assert.equal(await loadDraft('b1', 'expense'), null)
  assert.equal((await loadDraft('b1', 'trip')).data.amount, 'b')
})

test('the latest recent draft of a business is the one to reopen', async () => {
  db.clear()
  const now = Date.parse('2026-11-11T12:00:00Z')
  const put = (key, kind, updatedAt, businessId = 'b1') =>
    db.set(key, { businessId, kind, updatedAt, data: {}, files: [] })
  put('b1:expense', 'expense', '2026-11-11T11:50:00Z')
  put('b1:trip', 'trip', '2026-11-11T11:58:00Z')
  put('b2:expense', 'expense', '2026-11-11T11:59:00Z', 'b2')
  assert.equal((await latestDraft('b1', 15 * 60e3, now)).kind, 'trip')
  assert.equal(await latestDraft('b1', 60e3, now), null, 'too old')
  assert.equal(await latestDraft('nobody', 15 * 60e3, now), null)
})
