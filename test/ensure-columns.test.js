import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The token comes from Google's sign-in script, so it's swapped out here —
// see provision.test.js.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { EXPENSE_HEADERS, MILEAGE_HEADERS, fetchColumn } = await import('../src/lib/google-api.js')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

// What a Sheet written by the release before the meal, travel, vehicle and
// odometer columns looks like.
const OLD_EXPENSES = EXPENSE_HEADERS.slice(0, 12)
const OLD_MILEAGE = MILEAGE_HEADERS.slice(0, 12)

function fakeSheets(headerRow, tab = 'Expenses') {
  const calls = []
  const reply = (body) => new Response(JSON.stringify(body), { status: 200 })
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push({ method, url, body: opts.body ? JSON.parse(opts.body) : null })
    if (url.includes('/values/')) {
      const range = decodeURIComponent(url.split('/values/')[1].split('?')[0])
      if (range === `${tab}!1:1`) return reply({ values: [headerRow] })
      return reply({ values: [] })
    }
    if (url.includes(':batchUpdate')) return reply({})
    if (url.includes('sheets.googleapis.com')) {
      return reply({ sheets: [{ properties: { title: tab, sheetId: 42 } }] })
    }
    return reply({})
  }
  return calls
}

const batches = (calls) =>
  calls.filter((c) => c.method === 'POST' && c.url.includes(':batchUpdate')).map((c) => c.body)
const headerWrites = (calls) => calls.filter((c) => c.method === 'PUT')

test("a Sheet from the release before, with a column of the person's own, gets room made for the new ones", async () => {
  const calls = fakeSheets([...OLD_EXPENSES, 'Approved by', 'Project'])
  await fetchColumn('sheet-a', 'Expenses', 9)

  const [batch] = batches(calls)
  assert.deepEqual(batch.requests[0].insertDimension, {
    range: { sheetId: 42, dimension: 'COLUMNS', startIndex: 12, endIndex: 17 },
    inheritFromBefore: false,
  })
  const [write] = headerWrites(calls)
  assert.match(decodeURIComponent(write.url), /Expenses!M1:Q1/, 'the headers go in the new columns')
  assert.deepEqual(write.body.values, [EXPENSE_HEADERS.slice(12)])
  // Room first, then the headers: never the other way round.
  assert.ok(calls.indexOf(calls.find((c) => c.url.includes(':batchUpdate'))) < calls.indexOf(write))
})

test('a Sheet from the release before with nothing of theirs after it just gets the headers', async () => {
  const calls = fakeSheets(OLD_EXPENSES)
  await fetchColumn('sheet-b', 'Expenses', 9)
  assert.equal(batches(calls).length, 0, 'no columns are inserted when none is in the way')
  assert.deepEqual(headerWrites(calls)[0].body.values, [EXPENSE_HEADERS.slice(12)])
})

test('the Mileage tab is made room for the same way', async () => {
  const calls = fakeSheets([...OLD_MILEAGE, 'Client'], 'Mileage')
  await fetchColumn('sheet-c', 'Mileage', 10)
  assert.deepEqual(batches(calls)[0].requests[0].insertDimension.range, {
    sheetId: 42,
    dimension: 'COLUMNS',
    startIndex: 12,
    endIndex: 15,
  })
})

test('a Sheet that already has the new columns is left exactly as it is', async () => {
  const calls = fakeSheets([...EXPENSE_HEADERS, 'Approved by'])
  await fetchColumn('sheet-d', 'Expenses', 9)
  assert.equal(batches(calls).length, 0)
  assert.equal(headerWrites(calls).length, 0)
})

test('a column of an earlier release that has been moved still stops everything, and changes nothing', async () => {
  const moved = [...OLD_EXPENSES]
  ;[moved[1], moved[2]] = [moved[2], moved[1]]
  const calls = fakeSheets(moved)
  await assert.rejects(() => fetchColumn('sheet-e', 'Expenses', 9), /columns don't match/)
  assert.equal(batches(calls).length, 0)
  assert.equal(headerWrites(calls).length, 0)
})
