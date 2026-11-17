import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// The Sheet is replaced by an in-memory one: what's under test is how a row
// is found, checked and written to, not Google.
let sheet
let writes
let incomeTabExists = false
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('google-api.js'), {
  exports: {
    EXPENSE_HEADERS: [
      'Date',
      'Vendor / Payee',
      'Amount',
      'Category',
      'Payment Method',
      'Business Purpose',
      'Receipt',
      'Notes',
      'Logged At',
      'Entry ID',
      'Edited At',
      'No Receipt Reason',
      'Meal Type',
      'Business Associates',
      'Travel Destination',
      'Travel Start',
      'Travel End',
    ],
    INCOME_HEADERS: [
      'Date',
      'Payer',
      'Amount',
      'Kind',
      'Received Via',
      'Form Expected',
      'Description',
      'Notes',
      'Logged At',
      'Entry ID',
      'Edited At',
    ],
    tabExists: async () => incomeTabExists,
    MILEAGE_HEADERS: [
      'Date',
      'From',
      'To',
      'Business Purpose',
      'Miles',
      'Rate ($/mi)',
      'Amount',
      'Evidence',
      'Notes',
      'Logged At',
      'Entry ID',
      'Edited At',
      'Vehicle',
      'Odometer Start',
      'Odometer End',
    ],
    fetchTabValues: async (_id, tab) => sheet[tab].map((r) => r.main),
    fetchRow: async (_id, tab, rowNumber) =>
      sheet[tab][rowNumber - 2] ?? { main: [], formulas: [] },
    fetchColumn: async (_id, tab, index) => sheet[tab].map((r) => r.main[index] ?? ''),
    updateTabRow: async (_id, tab, rowNumber, values) =>
      writes.push(['update', tab, rowNumber, values]),
    deleteTabRow: async (_id, tab, rowNumber) => writes.push(['delete', tab, rowNumber]),
  },
})
let evidenceCalls
mock.module(url('evidence.js'), {
  exports: {
    evidenceFolderId: () => 'folder',
    addEvidence: async (...args) => {
      evidenceCalls.push(['add', ...args])
      return args[2] ?? 'https://drive.example/new'
    },
    trashEvidence: async (_b, entry) => {
      evidenceCalls.push(['trash', entry.evidenceUrl])
      writes.push(['trash'])
    },
  },
})
const ledger = await import('../src/lib/ledger.js')

const business = { spreadsheetId: 's' }

// A row as the Sheet reads it back: [date, vendor, amount, category, paid
// with, purpose, receipt label, notes, logged at, id, edited at].
function expense({
  id = 'aaaaaaaa',
  date = '2026-09-18',
  vendor = 'Office Depot',
  amount = 12.5,
  receipt = '',
  edited = '',
  notes = '',
} = {}) {
  const main = [
    date,
    vendor,
    amount,
    'Supplies',
    'Card',
    'paper',
    receipt,
    notes,
    `${date}T10:00:00Z`,
    id,
    edited,
  ]
  const formulas = [...main]
  if (receipt) formulas[6] = '=HYPERLINK("https://drive.example/r","Receipt")'
  return { main, formulas }
}

beforeEach(() => {
  sheet = { Expenses: [], Mileage: [] }
  incomeTabExists = false
  writes = []
  evidenceCalls = []
})

const fields = (over = {}) => ({
  date: '2026-09-18',
  vendor: 'Office Depot',
  amount: '12.50',
  category: 'Supplies',
  paymentMethod: 'Card',
  description: 'paper',
  notes: '',
  ...over,
})
const opened = (over = {}) => ({
  type: 'expense',
  tab: 'Expenses',
  rowNumber: 2,
  id: 'aaaaaaaa',
  loggedAt: '2026-09-18T10:00:00Z',
  editedAt: '',
  fields: fields({ amount: 12.5 }),
  ...over,
})

test('the Ledger is listed newest first, skipping blank rows, with receipts flagged but not linked', async () => {
  sheet.Expenses = [
    expense({ id: 'a1', date: '2026-01-02' }),
    { main: [], formulas: [] },
    expense({ id: 'a2', date: '2026-03-04', receipt: 'Receipt' }),
  ]
  const entries = await ledger.fetchLedger(business)
  assert.deepEqual(
    entries.map((e) => [e.id, e.rowNumber, e.hasEvidence]),
    [
      ['a2', 4, true],
      ['a1', 2, false],
    ],
  )
  assert.equal(entries[0].evidenceUrl, null, 'the link is only read for the one row that is opened')
})

test('a row is found by its ID even when the ID has been turned into a number', async () => {
  sheet.Expenses = [expense({ id: 'bbbbbbbb' }), expense({ id: 123456 })]
  const found = await ledger.findLedgerEntry(business, 'expense', '00123456')
  assert.equal(found.rowNumber, 3)
  assert.equal(await ledger.findLedgerEntry(business, 'expense', 'cccccccc'), null)
})

test('opening an entry reads the row fresh, with its receipt link', async () => {
  sheet.Expenses = [expense({ receipt: 'Receipt' })]
  const entry = await ledger.loadLedgerEntry(business, {
    type: 'expense',
    rowNumber: 2,
    id: 'aaaaaaaa',
  })
  assert.equal(entry.evidenceUrl, 'https://drive.example/r')
})

test('an edit to a row that is where it was and unchanged goes straight to that row', async () => {
  sheet.Expenses = [expense()]
  await ledger.updateLedgerEntry(business, opened(), fields({ vendor: 'Staples' }))
  assert.deepEqual(
    writes.map((w) => w.slice(0, 3)),
    [['update', 'Expenses', 2]],
  )
  assert.equal(writes[0][3][1], "'Staples")
  assert.equal(writes[0][3][9], "'aaaaaaaa")
  assert.match(writes[0][3][10], /^'\d{4}-/, 'stamped as edited')
})

test('a row that moved is found again by its ID and the edit lands on it, not on its neighbour', async () => {
  // Two rows were inserted above it since it was opened at row 2.
  sheet.Expenses = [expense({ id: 'x1', vendor: 'Other' }), expense({ id: 'x2' }), expense()]
  await ledger.updateLedgerEntry(business, opened(), fields({ vendor: 'Staples' }))
  assert.deepEqual(
    writes.map((w) => w.slice(0, 3)),
    [['update', 'Expenses', 4]],
  )
})

test('a row someone changed in the Sheet since it was opened is not overwritten', async () => {
  sheet.Expenses = [expense({ notes: 'changed by the accountant' })]
  await assert.rejects(
    ledger.updateLedgerEntry(business, opened(), fields({ vendor: 'Staples' })),
    ledger.RowChangedError,
  )
  assert.deepEqual(writes, [])
  assert.deepEqual(evidenceCalls, [], 'no files are uploaded for a save that will be refused')
})

test('an Edited At stamp that is newer than the one opened is a change too', async () => {
  sheet.Expenses = [expense({ edited: '2026-10-01T00:00:00Z' })]
  await assert.rejects(
    ledger.updateLedgerEntry(business, opened({ editedAt: '' }), fields()),
    ledger.RowChangedError,
  )
})

test('a row deleted in the Sheet is reported as gone, for edits and deletes alike', async () => {
  sheet.Expenses = [expense({ id: 'someone-else' })]
  await assert.rejects(ledger.updateLedgerEntry(business, opened(), fields()), ledger.RowGoneError)
  await assert.rejects(ledger.deleteLedgerEntry(business, opened()), ledger.RowGoneError)
  assert.deepEqual(writes, [])
})

test('a legacy row with no ID is checked by position and content', async () => {
  const legacy = (vendor) => {
    const r = expense({ id: '', vendor })
    return { main: r.main.slice(0, 9), formulas: r.formulas.slice(0, 9) }
  }
  sheet.Expenses = [legacy('Office Depot')]
  const entry = opened({ id: null })
  await ledger.updateLedgerEntry(business, entry, fields({ vendor: 'Staples' }))
  assert.equal(writes[0][2], 2)
  assert.match(writes[0][3][9], /^'.{8}$/, 'given an ID while it is being rewritten anyway')

  // A sort slid a different row into that position.
  writes = []
  sheet.Expenses = [legacy('Somebody Else')]
  await assert.rejects(ledger.updateLedgerEntry(business, entry, fields()), ledger.RowChangedError)
  assert.deepEqual(writes, [])

  // The position is empty now.
  sheet.Expenses = []
  await assert.rejects(ledger.deleteLedgerEntry(business, entry), ledger.RowGoneError)
})

test('new files are added to the receipt link the row has now, not the one that was opened', async () => {
  sheet.Expenses = [expense({ receipt: 'Receipt' })]
  await ledger.updateLedgerEntry(business, opened(), fields(), ['file'])
  const [, , , existingUrl] = evidenceCalls[0]
  assert.equal(existingUrl, 'https://drive.example/r')
})

test('deleting trashes the files before removing the row, and removes the row it found', async () => {
  sheet.Expenses = [expense({ id: 'x1' }), expense({ receipt: 'Receipt' })]
  await ledger.deleteLedgerEntry(business, opened(), { trashFiles: true })
  assert.deepEqual(
    writes.map((w) => w.slice(0, 3)),
    [['trash'], ['delete', 'Expenses', 3]],
  )
})

test('entry fields compare as the Sheet stores them: numbers as numbers, text trimmed', () => {
  assert.ok(
    ledger.sameFields(
      'expense',
      fields({ amount: '12.50' }),
      fields({ amount: 12.5, vendor: 'Office Depot ' }),
    ),
  )
  assert.ok(!ledger.sameFields('expense', fields({ amount: '12.51' }), fields({ amount: 12.5 })))
  const trip = {
    date: 'd',
    from: 'a',
    to: 'b',
    purpose: '',
    notes: '',
    miles: '12.4',
    rate: '0.76',
  }
  assert.ok(ledger.sameFields('mileage', trip, { ...trip, miles: 12.4, rate: 0.76 }))
  assert.ok(!ledger.sameFields('mileage', trip, { ...trip, to: 'c' }))
})

test('a lone file links as one attachment and a folder as several', () => {
  const entries = [
    { type: 'expense', id: 'aaaaaaaa', rowNumber: 2, hasEvidence: true },
    { type: 'expense', id: 'bbbbbbbb', rowNumber: 3, hasEvidence: true },
  ]
  const links = new Map([
    ['expense:aaaaaaaa', 'https://drive.google.com/file/d/abc123/view'],
    ['expense:bbbbbbbb', 'https://drive.google.com/drive/folders/def456'],
  ])
  const [a, b] = ledger.withAttachmentKinds(entries, links)
  assert.equal(a.attachmentKind, 'file')
  assert.equal(b.attachmentKind, 'folder')
})

test('no kind is claimed without a link, for a link that isn’t Drive’s, or for a row with no ID', () => {
  const entries = [
    { type: 'expense', id: 'aaaaaaaa', rowNumber: 2, hasEvidence: false },
    { type: 'expense', id: 'bbbbbbbb', rowNumber: 3, hasEvidence: true },
    { type: 'mileage', id: null, rowNumber: 2, hasEvidence: true },
    { type: 'expense', id: 'cccccccc', rowNumber: 4, hasEvidence: true },
  ]
  const links = new Map([
    ['expense:bbbbbbbb', 'https://example.com/receipt.pdf'],
    ['mileage:row:2', 'https://drive.google.com/file/d/abc123/view'],
  ])
  for (const e of ledger.withAttachmentKinds(entries, links)) {
    assert.equal(e.attachmentKind, undefined)
  }
})

test('sameFields sees a changed meal detail or trip detail, and ignores how a reading is typed', () => {
  const meal = {
    date: '2026-09-18',
    vendor: 'Cafe',
    amount: 20,
    category: 'Meals (50%)',
    paymentMethod: 'Card',
    description: 'lunch',
    notes: '',
    noReceiptReason: '',
    mealType: 'Business associate',
    businessAssociates: 'Jane Park',
    travelDestination: '',
    travelStart: '',
    travelEnd: '',
  }
  assert.ok(ledger.sameFields('expense', meal, { ...meal, amount: '20.00' }))
  assert.ok(!ledger.sameFields('expense', meal, { ...meal, businessAssociates: 'Tom Lee' }))
  assert.ok(!ledger.sameFields('expense', meal, { ...meal, mealType: 'Travel' }))
  assert.ok(!ledger.sameFields('expense', meal, { ...meal, travelStart: '2026-09-01' }))

  const trip = {
    date: '2026-09-18',
    from: 'a',
    to: 'b',
    purpose: 'p',
    miles: 12.4,
    rate: 0.76,
    notes: '',
    vehicle: 'Civic',
    odometerStart: 100,
    odometerEnd: 112.4,
  }
  assert.ok(
    ledger.sameFields('mileage', trip, { ...trip, odometerStart: '100.0', odometerEnd: '112.40' }),
  )
  assert.ok(
    !ledger.sameFields('mileage', trip, { ...trip, odometerEnd: '' }),
    'a removed reading is a change',
  )
  assert.ok(!ledger.sameFields('mileage', trip, { ...trip, vehicle: 'Truck' }))
  assert.ok(
    ledger.sameFields(
      'mileage',
      { ...trip, odometerStart: '', odometerEnd: '' },
      { ...trip, odometerStart: undefined, odometerEnd: '' },
    ),
    'no reading either way',
  )
})

// --- the Income tab in the Ledger ----------------------------------------------

test('a business that tracks income has its Income tab read, and its entries listed', async () => {
  sheet.Expenses = []
  sheet.Mileage = []
  sheet.Income = [
    {
      main: [
        '2026-03-10',
        'Acme Corp',
        1500,
        'Client or customer payment',
        'Bank transfer',
        '1099-NEC',
        'retainer',
        '',
        '2026-03-10T09:00:00.000Z',
        'incaaaaa',
        '',
      ],
      formulas: [],
    },
  ]
  const entries = await ledger.fetchLedger({ spreadsheetId: 's', modules: ['expenses', 'income'] })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].type, 'income')
  assert.equal(entries[0].fields.payer, 'Acme Corp')
  assert.equal(entries[0].fields.amount, 1500)
})

test('a business that does not track income, and has no Income tab, never reads it', async () => {
  sheet.Expenses = []
  sheet.Mileage = []
  sheet.Income = [{ main: ['2026-03-10', 'Should not be read'], formulas: [] }]
  const entries = await ledger.fetchLedger({ spreadsheetId: 's' })
  assert.deepEqual(entries, [])
})

test('a business that switched income off still lists what is already in its Income tab', async () => {
  sheet.Expenses = []
  sheet.Mileage = []
  sheet.Income = [
    {
      main: ['2026-03-10', 'Acme Corp', 1500, 'Tips', '', '', '', '', 't', 'incbbbbb', ''],
      formulas: [],
    },
  ]
  incomeTabExists = true
  const entries = await ledger.fetchLedger({ spreadsheetId: 's', modules: ['expenses'] })
  assert.equal(entries.length, 1, 'records do not vanish because a setting changed')
  assert.equal(entries[0].type, 'income')
})

test('an income entry is edited in its own tab, with no files touched', async () => {
  sheet.Income = [
    {
      main: ['2026-03-10', 'Acme Corp', 1500, 'Tips', '', '', '', '', 't', 'incccccc', ''],
      formulas: [],
    },
  ]
  const entry = {
    type: 'income',
    tab: 'Income',
    rowNumber: 2,
    id: 'incccccc',
    loggedAt: 't',
    editedAt: '',
    fields: {
      date: '2026-03-10',
      payer: 'Acme Corp',
      amount: 1500,
      kind: 'Tips',
      receivedVia: '',
      form: '',
      description: '',
      notes: '',
    },
  }
  await ledger.updateLedgerEntry({ spreadsheetId: 's' }, entry, { ...entry.fields, amount: 1600 })
  assert.equal(writes[0][0], 'update')
  assert.equal(writes[0][1], 'Income')
  assert.equal(writes[0][3][2], 1600)
  assert.equal(writes[0][3][9], "'incccccc")
  assert.equal(evidenceCalls.length, 0, 'income has no files to add')
})
