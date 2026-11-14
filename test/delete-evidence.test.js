import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The token comes from Google's sign-in script, so it's swapped out here —
// see provision.test.js.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { inspectEvidence, trashEvidence, entryEvidenceUrl } = await import('../src/lib/evidence.js')
const { EXPENSE_HEADERS } = await import('../src/lib/google-api.js')
const { deleteLedgerEntry } = await import('../src/lib/ledger.js')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const business = { name: 'Acme', spreadsheetId: 'SHEET', expensesFolderId: 'R', tripsFolderId: 'T' }
const fileUrl = (id) => `https://drive.google.com/file/d/${id}/view`
const folderUrl = (id) => `https://drive.google.com/drive/folders/${id}`

// The one row of the Sheet the entry below lives in, as Sheets reads it back.
const link = '=HYPERLINK("https://drive.google.com/file/d/f1/view","Receipt")'
const ROW = [
  '2026-09-18',
  'Office Depot',
  12.5,
  'Supplies',
  'Card',
  '',
  'Receipt',
  '',
  't',
  'abc',
  '',
]

// A small stand-in for Drive (and the bits of Sheets a row delete touches).
// `items` maps an id to what Drive would say about it; anything else is a 404.
// `failOn` makes a matching request fail with a 500. `at` is the row the entry
// is really in (null if it's been deleted from the Sheet).
function fakeGoogle(items, { failOn, at = 5 } = {}) {
  const calls = []
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push({ method, url, body: opts.body })
    if (failOn?.({ url, method })) return reply({ error: { message: 'boom' } }, 500)
    if (url.includes('/values/')) {
      const range = decodeURIComponent(url.split('/values/')[1].split('?')[0])
      // Bizlog looks at the header row before it reads or writes by position.
      if (range === 'Expenses!1:1') return reply({ values: [EXPENSE_HEADERS] })
      const one = /^Expenses!A(\d+):[A-Z]+\d+$/.exec(range)
      if (one) {
        // Asked for formulas, the Receipt cell is the HYPERLINK that holds its link.
        const formulas = url.includes('valueRenderOption=FORMULA')
        const cells = formulas ? ROW.map((c, i) => (i === 6 ? link : c)) : ROW
        return reply({ values: Number(one[1]) === at ? [cells] : [] })
      }
      if (range === 'Expenses!J2:J') {
        const ids = []
        if (at) {
          for (let n = 2; n < at; n++) ids.push([`other${n}`])
          ids.push(['abc'])
        }
        return reply({ values: ids })
      }
      return reply({})
    }
    if (url.includes('sheets.googleapis.com') && method === 'GET') {
      return reply({ sheets: [{ properties: { title: 'Expenses', sheetId: 7 } }] })
    }
    if (url.includes(':batchUpdate')) return reply({})
    if (url.includes('/drive/v3/files?')) {
      const parent = /'([^']+)' in parents/.exec(decodeURIComponent(url.replace(/\+/g, ' ')))[1]
      return reply({
        files: Object.values(items).filter((i) => i.parents?.includes(parent) && !i.trashed),
      })
    }
    const id = url.split('/files/')[1].split('?')[0]
    if (!items[id]) return reply({ error: { message: 'not found' } }, 404)
    if (method === 'PATCH') return reply({ id, trashed: true })
    return reply(items[id])
  }
  return calls
}

const trashed = (calls) =>
  calls.filter((c) => c.method === 'PATCH').map((c) => c.url.split('/files/')[1].split('?')[0])

const receipt = { id: 'f1', name: '2026-09-15 Office Depot [abc].jpg', parents: ['R'] }
const entry = { type: 'expense', evidenceUrl: fileUrl('f1') }

test('an entry with no files has nothing to ask about', async () => {
  assert.deepEqual(await inspectEvidence(business, { type: 'expense', evidenceUrl: null }), {
    state: 'none',
  })
})

test('a file sitting in the business’s Expenses folder is the entry’s to delete', async () => {
  fakeGoogle({ f1: receipt })
  const found = await inspectEvidence(business, entry)
  assert.equal(found.state, 'ok')
  assert.equal(found.kind, 'file')
  assert.equal(found.files.length, 1)
  assert.equal(found.name, receipt.name)
})

test('an entry’s folder is counted, and trashing it trashes only the folder', async () => {
  const calls = fakeGoogle({
    d1: { id: 'd1', name: 'folder', parents: ['R'] },
    a: { id: 'a', name: 'a.jpg', parents: ['d1'] },
    b: { id: 'b', name: 'b.jpg', parents: ['d1'] },
    c: { id: 'c', name: 'c.pdf', parents: ['d1'] },
  })
  const found = await inspectEvidence(business, { type: 'expense', evidenceUrl: folderUrl('d1') })
  assert.equal(found.kind, 'folder')
  assert.equal(found.files.length, 3)
  await trashEvidence(business, { type: 'expense', evidenceUrl: folderUrl('d1') })
  assert.deepEqual(trashed(calls), ['d1'])
})

test('trips look in the Trips folder, not Expenses', async () => {
  fakeGoogle({ f1: { ...receipt, parents: ['T'] } })
  assert.equal((await inspectEvidence(business, { ...entry, type: 'mileage' })).state, 'ok')
  assert.equal((await inspectEvidence(business, entry)).state, 'foreign')
})

test('files that aren’t in the business’s own folder are never trashed', async () => {
  const calls = fakeGoogle({ f1: { ...receipt, parents: ['SOMEONE-ELSES-FOLDER'] } })
  const found = await inspectEvidence(business, entry)
  assert.equal(found.state, 'foreign')
  assert.match(found.reason, /isn’t inside this business’s Expenses folder/)
  await assert.rejects(trashEvidence(business, entry), /won't delete these files/)
  assert.deepEqual(trashed(calls), [])
})

test('a link to the whole evidence folder is never trashed', async () => {
  const calls = fakeGoogle({ R: { id: 'R', name: 'Expenses', parents: ['biz'] } })
  const link = { type: 'expense', evidenceUrl: folderUrl('R') }
  assert.equal((await inspectEvidence(business, link)).state, 'foreign')
  await assert.rejects(trashEvidence(business, link), /won't delete/)
  assert.deepEqual(trashed(calls), [])
})

test('a link that isn’t a Drive link is left alone', async () => {
  const calls = fakeGoogle({})
  const link = { type: 'expense', evidenceUrl: 'https://example.com/receipt.jpg' }
  assert.equal((await inspectEvidence(business, link)).state, 'foreign')
  await assert.rejects(trashEvidence(business, link), /won't delete/)
  assert.equal(calls.length, 0)
})

test('a business with no Trips folder says so rather than guessing', async () => {
  fakeGoogle({ f1: receipt })
  const found = await inspectEvidence(
    { ...business, tripsFolderId: '' },
    { ...entry, type: 'mileage' },
  )
  assert.equal(found.state, 'foreign')
  assert.match(found.reason, /no Trips folder/)
})

test('files already deleted or already in the trash are nothing to do', async () => {
  let calls = fakeGoogle({})
  assert.equal((await inspectEvidence(business, entry)).state, 'gone')
  await trashEvidence(business, entry)
  assert.deepEqual(trashed(calls), [])
  calls = fakeGoogle({ f1: { ...receipt, trashed: true } })
  assert.equal((await inspectEvidence(business, entry)).state, 'gone')
  await trashEvidence(business, entry)
  assert.deepEqual(trashed(calls), [])
})

test('not being able to ask Drive is an error, never a yes', async () => {
  fakeGoogle({ f1: receipt }, { failOn: ({ url }) => url.includes('/files/f1') })
  await assert.rejects(inspectEvidence(business, entry), /500/)
  await assert.rejects(trashEvidence(business, entry), /500/)
})

test('a queued entry’s files are found even when only part of an upload got through', () => {
  assert.equal(entryEvidenceUrl({ evidenceUrl: 'a' }), 'a')
  assert.equal(entryEvidenceUrl({ uploadProgress: { url: 'b', done: 2 } }), 'b')
  assert.equal(entryEvidenceUrl({ evidenceUrl: 'a', uploadProgress: { url: 'b' } }), 'a')
  assert.equal(entryEvidenceUrl({}), null)
  assert.equal(entryEvidenceUrl(null), null)
})

const row = {
  type: 'expense',
  tab: 'Expenses',
  rowNumber: 5,
  id: 'abc',
  loggedAt: 't',
  fields: {
    date: '2026-09-18',
    vendor: 'Office Depot',
    amount: 12.5,
    category: 'Supplies',
    paymentMethod: 'Card',
    description: '',
    notes: '',
  },
  evidenceUrl: fileUrl('f1'),
}
const rowDeleted = (calls) => calls.some((c) => c.url.includes(':batchUpdate'))

test('deleting a row can leave its files alone', async () => {
  const calls = fakeGoogle({ f1: receipt })
  await deleteLedgerEntry(business, row)
  assert.equal(rowDeleted(calls), true)
  assert.deepEqual(trashed(calls), [])
})

test('deleting a row can take its files to the trash first', async () => {
  const calls = fakeGoogle({ f1: receipt })
  await deleteLedgerEntry(business, row, { trashFiles: true })
  assert.deepEqual(trashed(calls), ['f1'])
  assert.equal(rowDeleted(calls), true)
  assert.ok(
    calls.findIndex((c) => c.method === 'PATCH') <
      calls.findIndex((c) => c.url.includes(':batchUpdate')),
  )
})

test('if the files can’t be trashed the row stays, so it can be tried again', async () => {
  const calls = fakeGoogle({ f1: receipt }, { failOn: ({ method }) => method === 'PATCH' })
  await assert.rejects(deleteLedgerEntry(business, row, { trashFiles: true }), /500/)
  assert.equal(rowDeleted(calls), false)
})

test('a row that has moved is found again by its ID, and that is the row deleted', async () => {
  const calls = fakeGoogle({ f1: receipt }, { at: 7 })
  await deleteLedgerEntry(business, row, { trashFiles: true })
  assert.deepEqual(trashed(calls), ['f1'])
  const batch = calls.find((c) => c.url.includes(':batchUpdate'))
  assert.equal(JSON.parse(batch.body).requests[0].deleteDimension.range.startIndex, 6)
})

test('a row that is gone is neither deleted nor has its files trashed', async () => {
  const calls = fakeGoogle({ f1: receipt }, { at: null })
  await assert.rejects(
    deleteLedgerEntry(business, row, { trashFiles: true }),
    /no longer in your Sheet/,
  )
  assert.deepEqual(trashed(calls), [])
  assert.equal(rowDeleted(calls), false)
})

test('if the row can’t be deleted after the files were trashed, it says exactly that', async () => {
  fakeGoogle({ f1: receipt }, { failOn: ({ url }) => url.includes(':batchUpdate') })
  await assert.rejects(
    deleteLedgerEntry(business, row, { trashFiles: true }),
    /files were moved to the Drive trash, but the row couldn't be deleted/,
  )
})
