import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readZip } from './zip-reader.js'

// Drive is replaced by a table of folders and files; what's under test is how
// a year's receipts are found, sized, split and packed — and what is said
// when one can't be fetched.
let folders // folderId -> [{ id, name, mimeType, size }]
let infos // fileId -> info
let blobs // fileId -> Blob | Error
let links // Map for fetchEvidenceLinks
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('google-api.js'), {
  exports: {
    listFolderFilesAll: async (id) => folders[id] ?? [],
    getDriveFileInfo: async (id) => {
      if (!infos[id]) throw Object.assign(new Error('not found'), { status: 404 })
      return infos[id]
    },
    downloadDriveFile: async (id) => {
      const b = blobs[id]
      if (b instanceof Error) throw b
      return b
    },
  },
})
mock.module(url('ledger.js'), {
  exports: {
    fetchEvidenceLinks: async () => links,
    evidenceKey: (type, id, row) => `${type}:${id ?? `row:${row}`}`,
  },
})
const { buildBundlePart, planReceiptBundle, splitIntoParts, toCsv } =
  await import('../src/lib/receipt-bundle.js')

const business = { name: 'Acme / Co', expensesFolderId: 'EXP', tripsFolderId: 'TRIP' }
const file = (id, name, bytes) => ({ id, name, mimeType: 'image/jpeg', size: String(bytes) })
const blob = (n, fill = 1) => new Blob([new Uint8Array(n).fill(fill)])
const drive = (id) => `https://drive.google.com/file/d/${id}/view`
const folderLink = (id) => `https://drive.google.com/drive/folders/${id}`
const expense = (id, vendor, date = '2026-03-04') => ({
  type: 'expense',
  id,
  rowNumber: 2,
  hasEvidence: true,
  fields: { date, vendor, category: 'Supplies', amount: 12.5 },
})

beforeEach(() => {
  folders = {}
  infos = {}
  blobs = {}
  links = new Map()
})

test('parts hold whole entries, never split one, and a giant entry gets a part to itself', () => {
  const g = (...sizes) => ({ files: sizes.map((size) => ({ size })) })
  assert.deepEqual(splitIntoParts([g(40), g(40), g(40), g(40)], 100), [
    [0, 1],
    [2, 3],
  ])
  assert.deepEqual(splitIntoParts([g(60, 60), g(10)], 100), [[0], [1]], 'an entry stays together')
  assert.deepEqual(splitIntoParts([g(10), g(500), g(10)], 100), [[0], [1], [2]])
  assert.deepEqual(splitIntoParts([], 100), [])
})

test('csv cells are quoted where needed and cannot be run as a formula', () => {
  assert.equal(
    toCsv([['a', 'b,c', 'say "hi"', '=SUM(A1)', '@x', '-1']]),
    `a,"b,c","say ""hi""",'=SUM(A1),'@x,'-1\r\n`,
  )
})

test('the plan finds each entry’s file or folder and totals what there is', async () => {
  folders.EXP = [
    file('f1', '2026-03-04 Staples [aaaa1111].jpg', 100),
    {
      id: 'd1',
      name: '2026-03-05 Depot [bbbb2222]',
      mimeType: 'application/vnd.google-apps.folder',
    },
  ]
  folders.d1 = [file('f3', 'x (10).jpg', 30), file('f2', 'x (2).jpg', 20)]
  links.set('expense:aaaa1111', drive('f1'))
  links.set('expense:bbbb2222', folderLink('d1'))
  const plan = await planReceiptBundle(business, [
    expense('aaaa1111', 'Staples'),
    expense('bbbb2222', 'Depot'),
  ])
  assert.equal(plan.totalFiles, 3)
  assert.equal(plan.totalBytes, 150)
  assert.deepEqual(
    plan.groups[1].files.map((f) => f.name),
    ['x (2).jpg', 'x (10).jpg'],
    'in the order attached',
  )
  assert.equal(plan.groups[1].folderName, '2026-03-05 Depot [bbbb2222]')
  assert.deepEqual(plan.parts, [[0, 1]])
})

test('entries whose files can’t be found are reported with why, and the rest carry on', async () => {
  folders.EXP = [file('f1', 'a.jpg', 10)]
  links.set('expense:aaaa1111', drive('f1'))
  links.set('expense:cccc3333', drive('gone'))
  links.set('expense:dddd4444', 'https://example.com/not-drive')
  const plan = await planReceiptBundle(business, [
    expense('aaaa1111', 'A'),
    expense('cccc3333', 'C'),
    expense('dddd4444', 'D'),
    expense('eeee5555', 'E'),
    { ...expense('ffff6666', 'F'), hasEvidence: false },
  ])
  assert.equal(plan.groups.length, 1)
  assert.deepEqual(
    plan.missing.map((m) => [m.entry.id, m.reason]),
    [
      ['cccc3333', 'its file is gone, or this app can’t open it'],
      ['dddd4444', 'its link isn’t a Drive file or folder'],
      ['eeee5555', 'its link couldn’t be read from the Sheet'],
    ],
  )
})

test('a part is a zip of the receipts under a business and year folder, with an index', async () => {
  folders.EXP = [file('f1', '2026-03-04 Staples [aaaa1111].jpg', 5)]
  links.set('expense:aaaa1111', drive('f1'))
  blobs.f1 = blob(5, 7)
  const plan = await planReceiptBundle(business, [expense('aaaa1111', 'Staples')])
  const progress = []
  const {
    blob: zip,
    filename,
    failed,
  } = await buildBundlePart(business, 2026, plan, 0, {
    onProgress: (p) => progress.push(p.done),
  })
  assert.equal(
    filename,
    'Acme Co 2026 receipts.zip',
    'a slash in a business name can’t make a path',
  )
  assert.deepEqual(failed, [])
  assert.deepEqual(progress, [1])
  const files = await readZip(zip)
  assert.deepEqual(
    files.map((f) => f.name),
    [
      'Acme Co 2026 receipts/Expenses/2026-03-04 Staples [aaaa1111].jpg',
      'Acme Co 2026 receipts/index.csv',
    ],
  )
  assert.deepEqual([...files[0].data], [7, 7, 7, 7, 7])
  assert.match(
    files[1].text,
    /aaaa1111,2026-03-04,Expense,Staples,Supplies,12\.50,.*Staples \[aaaa1111\]\.jpg,ok/,
  )
})

test('a receipt that fails or arrives short is left out and named, not silently dropped or kept damaged', async () => {
  folders.EXP = [file('f1', 'ok.jpg', 4), file('f2', 'bad.jpg', 4), file('f3', 'short.jpg', 10)]
  links.set('expense:aaaa1111', drive('f1'))
  links.set('expense:bbbb2222', drive('f2'))
  links.set('expense:cccc3333', drive('f3'))
  links.set('expense:dddd4444', drive('nowhere'))
  blobs.f1 = blob(4)
  blobs.f2 = new Error('network down')
  blobs.f3 = blob(3)
  const plan = await planReceiptBundle(business, [
    expense('aaaa1111', 'Good'),
    expense('bbbb2222', 'Bad'),
    expense('cccc3333', 'Short'),
    expense('dddd4444', 'Lost'),
  ])
  const { blob: zip, failed } = await buildBundlePart(business, 2026, plan, 0)
  assert.deepEqual(
    failed.map((f) => f.entry.id),
    ['bbbb2222', 'cccc3333'],
  )
  const files = await readZip(zip)
  assert.deepEqual(
    files.map((f) => f.name.split('/').pop()),
    ['ok.jpg', 'index.csv', 'MISSING.txt'],
  )
  const missing = files.at(-1).text
  assert.match(missing, /Bad \[bbbb2222\] — bad\.jpg: network down/)
  assert.match(missing, /Short \[cccc3333\] — short\.jpg: it arrived incomplete \(3 of 10 bytes\)/)
  assert.match(missing, /Lost \[dddd4444\] — its file is gone/)
})

test('cancelling stops the download', async () => {
  folders.EXP = [file('f1', 'a.jpg', 1)]
  links.set('expense:aaaa1111', drive('f1'))
  blobs.f1 = blob(1)
  const plan = await planReceiptBundle(business, [expense('aaaa1111', 'A')])
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(buildBundlePart(business, 2026, plan, 0, { signal: controller.signal }), {
    name: 'AbortError',
  })
})
