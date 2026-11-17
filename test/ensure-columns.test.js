import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The token comes from Google's sign-in script, so it's swapped out here —
// see provision.test.js.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { EXPENSE_HEADERS, INCOME_HEADERS, MILEAGE_HEADERS, fetchColumn } =
  await import('../src/lib/google-api.js')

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

// --- tabs made the first time they're used (Income, Vehicles) ------------------

// A Sheet that really keeps its tabs: reading a tab that isn't there fails the
// way Google's does, and adding one makes it exist.
function fakeSheetWithTabs(initial) {
  const tabs = new Map(initial.map((t, i) => [t, { id: 10 + i, header: null }]))
  const calls = []
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ method, url, body })
    if (url.includes('/values/')) {
      const range = decodeURIComponent(url.split('/values/')[1].split('?')[0])
      const tab = range.split('!')[0]
      if (!tabs.has(tab)) {
        return reply({ error: { message: `Unable to parse range: ${range}` } }, 400)
      }
      if (method === 'PUT') {
        tabs.get(tab).header = body.values[0]
        return reply({})
      }
      if (/^[A-Za-z]+!1:1$/.test(range)) {
        const header = tabs.get(tab).header
        return reply({ values: header ? [header] : [] })
      }
      return reply({ values: [] })
    }
    if (url.includes(':batchUpdate')) {
      for (const r of body.requests) {
        if (r.addSheet) {
          tabs.set(r.addSheet.properties.title, { id: 99, header: null })
        }
      }
      return reply({})
    }
    if (url.includes('sheets.googleapis.com')) {
      return reply({
        sheets: [...tabs].map(([title, t]) => ({ properties: { title, sheetId: t.id } })),
      })
    }
    return reply({})
  }
  return { tabs, calls }
}

const addedTabs = (calls) =>
  calls
    .filter((c) => c.url.includes(':batchUpdate'))
    .flatMap((c) => c.body.requests)
    .filter((r) => r.addSheet)
    .map((r) => r.addSheet.properties.title)

test('the Income tab is made, with its headers, the first time it is used', async () => {
  const { tabs, calls } = fakeSheetWithTabs(['Expenses', 'Mileage'])
  await fetchColumn('sheet-f', 'Income', 9)
  assert.deepEqual(addedTabs(calls), ['Income'])
  assert.deepEqual(tabs.get('Income').header, INCOME_HEADERS)
})

test('using the Income tab again does not make it a second time', async () => {
  const { calls } = fakeSheetWithTabs(['Expenses', 'Mileage'])
  await fetchColumn('sheet-g', 'Income', 9)
  await fetchColumn('sheet-g', 'Income', 9)
  assert.deepEqual(addedTabs(calls), ['Income'])
})

test('an Income tab that someone else made a moment ago, with no headers yet, gets them', async () => {
  const { tabs, calls } = fakeSheetWithTabs(['Expenses', 'Mileage', 'Income'])
  await fetchColumn('sheet-h', 'Income', 9)
  assert.deepEqual(addedTabs(calls), [], 'it is there, so it is not added')
  assert.deepEqual(tabs.get('Income').header, INCOME_HEADERS)
})

test('an Income tab with headers is left exactly as it is', async () => {
  const { tabs, calls } = fakeSheetWithTabs(['Expenses', 'Mileage', 'Income'])
  tabs.get('Income').header = [...INCOME_HEADERS, 'My own column']
  await fetchColumn('sheet-i', 'Income', 9)
  assert.deepEqual(addedTabs(calls), [])
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 0)
})

test('reading a tab every business has adds nothing', async () => {
  const { tabs, calls } = fakeSheetWithTabs(['Expenses', 'Mileage'])
  tabs.get('Expenses').header = EXPENSE_HEADERS
  await fetchColumn('sheet-j', 'Expenses', 9)
  assert.deepEqual(addedTabs(calls), [])
})
