import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  isBusiness,
  loadBusinesses,
  saveBusinesses,
  loadActiveBusinessId,
  saveActiveBusinessId,
  parseConfigImport,
} from '../src/lib/config.js'

// A localStorage that can be made to misbehave, the way a full or blocked
// one does in a real browser.
function fakeStorage() {
  const data = new Map()
  const storage = {
    data,
    broken: false,
    getItem: (k) => {
      if (storage.broken) throw new Error('blocked')
      return data.has(k) ? data.get(k) : null
    },
    setItem: (k, v) => {
      if (storage.broken) throw new Error('quota exceeded')
      data.set(k, String(v))
    },
    removeItem: (k) => {
      if (storage.broken) throw new Error('blocked')
      data.delete(k)
    },
  }
  return storage
}

let storage
beforeEach(() => {
  storage = fakeStorage()
  globalThis.localStorage = storage
})
afterEach(() => {
  delete globalThis.localStorage
})

const biz = (id, extra = {}) => ({
  id,
  name: `Business ${id}`,
  spreadsheetId: `sheet-${id}`,
  driveFolderId: `folder-${id}`,
  expensesFolderId: `expenses-${id}`,
  tripsFolderId: `trips-${id}`,
  ...extra,
})

const KEY = 'bizlog.businesses'
const ASIDE = 'bizlog.businesses.unreadable'

test('a business needs an id, a name, a Sheet and a folder', () => {
  assert.equal(isBusiness(biz('a')), true)
  assert.equal(isBusiness({ ...biz('a'), spreadsheetId: '' }), false)
  assert.equal(isBusiness({ ...biz('a'), name: '  ' }), false)
  assert.equal(isBusiness(null), false)
  assert.equal(isBusiness('a'), false)
})

test('saved businesses load back unchanged, and nothing is set aside', () => {
  saveBusinesses([biz('a'), biz('b')])
  assert.deepEqual(loadBusinesses(), [biz('a'), biz('b')])
  assert.equal(storage.data.has(ASIDE), false)
})

test('nothing saved yet is an empty list', () => {
  assert.deepEqual(loadBusinesses(), [])
  assert.equal(storage.data.has(ASIDE), false)
})

test('an unreadable value is kept aside rather than lost to the next save', () => {
  storage.data.set(KEY, '{"oops')
  assert.deepEqual(loadBusinesses(), [])
  assert.equal(storage.data.get(ASIDE), '{"oops')
  saveBusinesses([biz('a')])
  assert.equal(storage.data.get(ASIDE), '{"oops')
})

test('a value that is not a list is kept aside too', () => {
  storage.data.set(KEY, JSON.stringify({ businesses: [biz('a')] }))
  assert.deepEqual(loadBusinesses(), [])
  assert.ok(storage.data.get(ASIDE).includes('sheet-a'))
})

test('unusable entries are dropped but the original is kept', () => {
  const raw = JSON.stringify([biz('a'), { id: 'b', name: 'No sheet' }, null])
  storage.data.set(KEY, raw)
  assert.deepEqual(loadBusinesses(), [biz('a')])
  assert.equal(storage.data.get(ASIDE), raw)
})

test('a record from before the evidence folders existed still loads', () => {
  const legacy = { id: 'a', name: 'Old', spreadsheetId: 's', driveFolderId: 'f' }
  storage.data.set(KEY, JSON.stringify([legacy]))
  assert.deepEqual(loadBusinesses(), [legacy])
})

test('storage that refuses reads is an empty list, not a crash', () => {
  storage.broken = true
  assert.deepEqual(loadBusinesses(), [])
  assert.equal(loadActiveBusinessId(), null)
})

test('a save that fails says so instead of pretending', () => {
  storage.broken = true
  assert.throws(() => saveBusinesses([biz('a')]), /Couldn't save to this device's storage/)
})

test('the remembered business is only a convenience and never throws', () => {
  storage.broken = true
  saveActiveBusinessId('a')
  saveActiveBusinessId(null)
})

test('a valid export is accepted as it is', () => {
  const list = [biz('a'), biz('b', { emoji: '🛠️' })]
  assert.deepEqual(parseConfigImport(JSON.stringify({ businesses: list })), list)
})

test('imports that would break or empty the list are refused, with a reason', () => {
  const imp = (value) => () =>
    parseConfigImport(typeof value === 'string' ? value : JSON.stringify(value))
  assert.throws(imp('not json'), /isn’t valid JSON/)
  assert.throws(imp({ hello: 1 }), /Not a Bizlog config export/)
  assert.throws(imp(null), /Not a Bizlog config export/)
  assert.throws(imp({ businesses: [] }), /no businesses/)
  assert.throws(imp({ businesses: [{ name: 'x' }] }), /missing its name or ID/)
  assert.throws(
    imp({ businesses: [biz('a'), { ...biz('b'), spreadsheetId: '' }] }),
    /“Business b” in that file is missing its Sheet ID/,
  )
  assert.throws(
    imp({ businesses: [{ ...biz('a'), tripsFolderId: undefined }] }),
    /missing its Trips folder ID/,
  )
  assert.throws(imp({ businesses: [biz('a'), biz('a')] }), /appears twice/)
})
