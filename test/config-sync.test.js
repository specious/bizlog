import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let drive // { home, files: [{ id, name, doc }] }
let writes
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('google-api.js'), {
  exports: {
    findHomeFolder: async () => drive.home,
    ensureHomeFolder: async () => {
      writes.push(['ensure-home'])
      return drive.home ?? { id: 'new-home' }
    },
    findFilesByName: async () => drive.files.map((f) => ({ id: f.id })),
    readJsonFile: async (id) => drive.files.find((f) => f.id === id).doc,
    createJsonFile: async (folder, name, doc) => writes.push(['create', folder, name, doc]),
    updateJsonFile: async (id, doc) => writes.push(['update', id, doc]),
  },
})
const { mergeConfigs, parseConfigDoc, syncConfigWithDrive } =
  await import('../src/lib/config-sync.js')

const biz = (id, over = {}) => ({
  id,
  name: id,
  spreadsheetId: `sheet-${id}`,
  driveFolderId: `folder-${id}`,
  expensesFolderId: `e-${id}`,
  tripsFolderId: `t-${id}`,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})
const none = { businesses: [], removed: [] }
const ids = (list) => list.map((b) => b.id)

beforeEach(() => {
  drive = { home: { id: 'home' }, files: [] }
  writes = []
})

test('a new device picks up what Drive has, and Drive picks up what the device has', () => {
  const m = mergeConfigs(
    { businesses: [biz('a')], removed: [] },
    { businesses: [biz('b')], removed: [] },
  )
  assert.deepEqual(ids(m.list), ['a', 'b'], 'this device’s order, then what is new to it')
  assert.deepEqual(ids(m.added), ['b'])
  assert.deepEqual(ids(m.doc.businesses), ['a', 'b'])
  assert.ok(m.changedLocal && m.changedRemote)
})

test('two copies already alike change nothing', () => {
  const both = { businesses: [biz('a'), biz('b')], removed: [] }
  const m = mergeConfigs(both, { businesses: [biz('b'), biz('a')], removed: [] })
  assert.equal(m.changedLocal, false, 'order alone is not a change')
  assert.equal(m.changedRemote, false)
})

test('the more recently changed copy of a business wins, whichever side it is on', () => {
  const old = biz('a', { spreadsheetId: 'old', updatedAt: '2026-02-01T00:00:00Z' })
  const fresh = biz('a', { spreadsheetId: 'repaired', updatedAt: '2026-03-01T00:00:00Z' })
  assert.equal(
    mergeConfigs({ businesses: [old], removed: [] }, { businesses: [fresh], removed: [] }).list[0]
      .spreadsheetId,
    'repaired',
  )
  assert.equal(
    mergeConfigs({ businesses: [fresh], removed: [] }, { businesses: [old], removed: [] }).list[0]
      .spreadsheetId,
    'repaired',
  )
})

test('a business removed on another device is dropped here, and is not brought back by a stale copy', () => {
  const removedAt = '2026-04-01T00:00:00Z'
  const m = mergeConfigs(
    { businesses: [biz('a'), biz('b')], removed: [] },
    { businesses: [biz('b')], removed: [{ id: 'a', removedAt }] },
  )
  assert.deepEqual(ids(m.list), ['b'])
  assert.deepEqual(ids(m.dropped), ['a'])
  assert.deepEqual(m.removed, [{ id: 'a', removedAt }])
  // And the other way: this device removed it, Drive's copy still has it.
  const n = mergeConfigs(
    { businesses: [biz('b')], removed: [{ id: 'a', removedAt }] },
    { businesses: [biz('a'), biz('b')], removed: [] },
  )
  assert.deepEqual(ids(n.doc.businesses), ['b'], 'Drive is told it is gone')
  assert.ok(n.changedRemote)
})

test('a business added back after it was removed survives the old removal', () => {
  const back = biz('a', { updatedAt: '2026-05-01T00:00:00Z' })
  const m = mergeConfigs(
    { businesses: [back], removed: [] },
    { businesses: [], removed: [{ id: 'a', removedAt: '2026-04-01T00:00:00Z' }] },
  )
  assert.deepEqual(ids(m.list), ['a'])
  assert.deepEqual(m.removed, [], 'the old tombstone is spent')
})

test('a removed business with entries still waiting here stays on this device, but not in Drive', () => {
  const m = mergeConfigs(
    { businesses: [biz('a')], removed: [] },
    { businesses: [], removed: [{ id: 'a', removedAt: '2026-04-01T00:00:00Z' }] },
    { protectedIds: new Set(['a']) },
  )
  assert.deepEqual(ids(m.list), ['a'])
  assert.deepEqual(ids(m.doc.businesses), [])
  assert.deepEqual(m.dropped, [])
})

test('only well-formed documents are accepted, so an unreadable one is never overwritten', () => {
  assert.throws(() => parseConfigDoc(null), /isn’t in a form/)
  assert.throws(() => parseConfigDoc({ businesses: 'x' }), /isn’t in a form/)
  assert.throws(() => parseConfigDoc({ businesses: [{ id: 'a' }] }), /can’t read/)
  assert.throws(() => parseConfigDoc({ version: 99, businesses: [] }), /newer version/)
  assert.deepEqual(parseConfigDoc({ businesses: [biz('a')] }).removed, [])
})

test('with nothing anywhere, nothing is created — not even the folder', async () => {
  drive.home = null
  const { wrote } = await syncConfigWithDrive(none)
  assert.equal(wrote, null)
  assert.deepEqual(writes, [])
})

test('the first device to have a business creates the file in the Bizlog folder', async () => {
  const { wrote, merge } = await syncConfigWithDrive({ businesses: [biz('a')], removed: [] })
  assert.equal(wrote, 'created')
  assert.deepEqual(ids(merge.list), ['a'])
  assert.equal(writes[0][1], 'home')
  assert.equal(writes[0][2], 'bizlog-businesses.json')
  assert.equal(writes[0][3].version, 1)
})

test('a device with an empty list adopts Drive’s without writing anything', async () => {
  drive.files = [{ id: 'f', doc: { version: 1, businesses: [biz('a'), biz('b')], removed: [] } }]
  const { wrote, merge } = await syncConfigWithDrive(none)
  assert.equal(wrote, null)
  assert.deepEqual(ids(merge.added), ['a', 'b'])
})

test('Drive is updated when this device knows something it doesn’t', async () => {
  drive.files = [{ id: 'f', doc: { businesses: [biz('a')], removed: [] } }]
  const { wrote } = await syncConfigWithDrive({ businesses: [biz('a'), biz('c')], removed: [] })
  assert.equal(wrote, 'updated')
  assert.deepEqual(ids(writes[0][2].businesses), ['a', 'c'])
})

test('two files made by two devices at once are united into the oldest', async () => {
  drive.files = [
    { id: 'old', doc: { businesses: [biz('a')], removed: [] } },
    { id: 'dup', doc: { businesses: [biz('b')], removed: [] } },
  ]
  const { merge, wrote } = await syncConfigWithDrive(none)
  assert.equal(wrote, 'updated')
  assert.equal(writes[0][1], 'old')
  assert.deepEqual(ids(writes[0][2].businesses).sort(), ['a', 'b'])
  assert.deepEqual(ids(merge.added).sort(), ['a', 'b'])
})

test('a file that can’t be read stops the sync before anything is written', async () => {
  drive.files = [{ id: 'f', doc: { businesses: 'garbage' } }]
  await assert.rejects(
    syncConfigWithDrive({ businesses: [biz('a')], removed: [] }),
    /isn’t in a form/,
  )
  assert.deepEqual(writes, [])
})
