import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The token comes from Google's sign-in script, so it's swapped out here —
// see provision.test.js.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { trashFile, trashBusinessFiles } = await import('../src/lib/google-api.js')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

// Records every PATCH; `status` says how Drive answers for a given file ID.
function fakeDrive(status = () => 200) {
  const trashed = []
  globalThis.fetch = async (url, opts = {}) => {
    const id = url.split('/files/')[1].split('?')[0]
    const code = status(id)
    if (code === 200) trashed.push({ id, body: JSON.parse(opts.body), method: opts.method })
    return new Response(JSON.stringify(code === 200 ? { id } : { error: { message: 'nope' } }), {
      status: code,
    })
  }
  return trashed
}

const business = {
  spreadsheetId: 'sheet',
  driveFolderId: 'folder',
  expensesFolderId: 'expenses',
  tripsFolderId: 'trips',
}

test('trashing sets trashed rather than deleting', async () => {
  const trashed = fakeDrive()
  await trashFile('abc')
  assert.deepEqual(trashed, [{ id: 'abc', body: { trashed: true }, method: 'PATCH' }])
})

test('something already gone counts as trashed', async () => {
  fakeDrive(() => 404)
  await trashFile('abc')
})

test('a business trashes its sheet and all three folders, once each', async () => {
  const trashed = fakeDrive()
  await trashBusinessFiles({ ...business, tripsFolderId: 'expenses' })
  assert.deepEqual(trashed.map((t) => t.id).sort(), ['expenses', 'folder', 'sheet'])
})

test('one failure is reported but the rest are still trashed', async () => {
  const trashed = fakeDrive((id) => (id === 'folder' ? 403 : 200))
  await assert.rejects(trashBusinessFiles(business), /1 of 4 Drive items/)
  assert.deepEqual(trashed.map((t) => t.id).sort(), ['expenses', 'sheet', 'trips'])
})
