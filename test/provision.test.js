import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// Needs --experimental-test-module-mocks (set in the npm test script): the
// token comes from Google's sign-in script, so it's swapped out here.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { provisionBusiness, createSpreadsheet, folderNameFor, sheetTitleFor } =
  await import('../src/lib/google-api.js')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'

// A stand-in for Drive and Sheets that records every call. `failOn` makes a
// matching request fail; `sheetDelayMs` makes Sheet creation the slow one.
function fakeGoogle({ failOn, sheetDelayMs = 0 } = {}) {
  const calls = []
  let folders = 0
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ method, url, body })
    if (failOn?.({ url, method, body })) return reply({ error: { message: 'boom' } }, 500)
    if (method === 'DELETE') return new Response(null, { status: 204 })
    if (method === 'GET' && url.includes('fields=parents')) return reply({ parents: ['root'] })
    if (method === 'GET') return reply({ files: [{ id: 'home' }] })
    if (method === 'PATCH') return reply({ id: 'moved' })
    if (url.includes('/values/')) return reply({})
    if (url === SHEETS) {
      await new Promise((resolve) => setTimeout(resolve, sheetDelayMs))
      return reply({ spreadsheetId: 'sheet' })
    }
    return reply({ id: `folder${++folders}` })
  }
  return calls
}

const deleted = (calls) =>
  calls
    .filter((c) => c.method === 'DELETE')
    .map((c) => c.url.split('/files/')[1].split('?')[0])
    .sort()

const isSheetCreate = ({ url, method }) => url === SHEETS && method === 'POST'

test('provisioning returns every id and reports each stage', async () => {
  fakeGoogle()
  const steps = []
  const ids = await provisionBusiness('Acme', (s) => steps.push(s))
  assert.deepEqual(ids, {
    driveFolderId: 'folder1',
    expensesFolderId: 'folder2',
    tripsFolderId: 'folder3',
    spreadsheetId: 'sheet',
  })
  assert.equal(steps.length, 4)
})

test('a failed subfolder waits for the Sheet, then removes the folder and the Sheet', async () => {
  const calls = fakeGoogle({ failOn: ({ body }) => body?.name === 'Trips', sheetDelayMs: 30 })
  await assert.rejects(provisionBusiness('Acme'), /boom/)
  assert.deepEqual(deleted(calls), ['folder1', 'sheet'])
})

test('a failed Sheet removes just the folder', async () => {
  const calls = fakeGoogle({ failOn: isSheetCreate })
  await assert.rejects(provisionBusiness('Acme'), /boom/)
  assert.deepEqual(deleted(calls), ['folder1'])
})

test('a failed move removes the folder and the Sheet', async () => {
  const calls = fakeGoogle({ failOn: ({ method }) => method === 'PATCH' })
  await assert.rejects(provisionBusiness('Acme'), /boom/)
  assert.deepEqual(deleted(calls), ['folder1', 'sheet'])
})

test('a Sheet whose headers fail to write is deleted rather than left behind', async () => {
  const calls = fakeGoogle({ failOn: ({ url }) => url.includes('/values/') })
  await assert.rejects(createSpreadsheet('Bizlog — Acme'), /boom/)
  assert.deepEqual(deleted(calls), ['sheet'])
})

// Renaming a business (rename-business.js) recognises what setting it up named
// things, so the two must agree.
test('the folder and the Sheet are named the way renaming expects', async () => {
  const calls = fakeGoogle()
  await provisionBusiness('Acme')
  const folderNames = calls
    .filter((c) => c.method === 'POST' && c.body?.mimeType)
    .map((c) => c.body.name)
  assert.ok(folderNames.includes(folderNameFor('Acme')))
  const sheet = calls.find(isSheetCreate)
  assert.equal(sheet.body.properties.title, sheetTitleFor('Acme'))
})
