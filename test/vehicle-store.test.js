import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// The Sheet is replaced by an in-memory one: what's under test is how a row is
// found, checked and written, not Google. (Same approach as ledger.test.js.)
let rows // the Vehicles tab's data rows, as the Sheet reads them back
let writes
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
    tabExists: async () => false,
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
    ensureVehiclesTab: async () => writes.push(['ensure-tab']),
    fetchTabValues: async () => rows.map((r) => [...r]),
    fetchRow: async (_id, _tab, rowNumber) => ({ main: rows[rowNumber - 2] ?? [], formulas: [] }),
    fetchColumn: async (_id, _tab, index) => rows.map((r) => r[index] ?? ''),
    appendRow: async (_id, _tab, row) => {
      writes.push(['append'])
      rows.push(row.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c)))
    },
    updateTabRow: async (_id, _tab, rowNumber, values) => {
      writes.push(['update', rowNumber])
      rows[rowNumber - 2] = values.map((c) =>
        typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c,
      )
    },
    deleteTabRow: async (_id, _tab, rowNumber) => {
      writes.push(['delete', rowNumber])
      rows.splice(rowNumber - 2, 1)
    },
  },
})
mock.module(url('evidence.js'), {
  exports: {
    evidenceFolderId: () => '',
    addEvidence: async () => '',
    trashEvidence: async () => {},
  },
})
const store = await import('../src/lib/vehicle-store.js')
const { RowChangedError } = await import('../src/lib/ledger.js')
const { buildVehicleRow } = await import('../src/lib/vehicle-records.js')

const business = { spreadsheetId: 's' }
const fields = {
  year: 2026,
  vehicle: 'Honda CR-V',
  placedInService: '2024-05-01',
  odometerStart: 44200,
  odometerEnd: 48561,
  commutingMiles: 0,
  availableOffDuty: 'Yes',
  otherVehicle: 'No',
  hasEvidence: 'Yes',
  evidenceWritten: 'Yes',
  notes: '',
}
const sheetRow = (f, id) =>
  buildVehicleRow(f, id, '2026-01-01T00:00:00.000Z').map((c) =>
    typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c,
  )

beforeEach(() => {
  rows = []
  writes = []
})

test('reading makes sure the tab is there first, and returns the newest year first', async () => {
  rows = [sheetRow({ ...fields, year: 2025 }, 'aaaaaaaa'), sheetRow(fields, 'bbbbbbbb'), []]
  const records = await store.fetchVehicleRecords(business)
  assert.deepEqual(writes[0], ['ensure-tab'])
  assert.deepEqual(
    records.map((r) => [r.id, r.fields.year, r.rowNumber]),
    [
      ['bbbbbbbb', 2026, 3],
      ['aaaaaaaa', 2025, 2],
    ],
    'a blank row in the middle is not a record',
  )
})

test('a new record is added with an ID, once', async () => {
  const saved = await store.saveVehicleRecord(business, fields)
  assert.equal(saved.id.length, 8)
  assert.equal(rows.length, 1)
  assert.equal(writes.filter((w) => w[0] === 'append').length, 1)
})

test('saving the same record again after a lost response is the record already there, not a second one', async () => {
  const first = await store.saveVehicleRecord(business, fields)
  const again = await store.saveVehicleRecord(business, fields)
  assert.equal(rows.length, 1)
  assert.equal(again.id, first.id)
})

test('a different record for the same vehicle and year is refused, not added', async () => {
  await store.saveVehicleRecord(business, fields)
  await assert.rejects(
    () => store.saveVehicleRecord(business, { ...fields, commutingMiles: 50 }),
    /already a record for Honda CR-V in 2026/,
  )
  assert.equal(rows.length, 1)
})

test('another vehicle, or another year, is its own record', async () => {
  await store.saveVehicleRecord(business, fields)
  await store.saveVehicleRecord(business, { ...fields, vehicle: 'Truck' })
  await store.saveVehicleRecord(business, { ...fields, year: 2027 })
  assert.equal(rows.length, 3)
})

test('a change is written to the row it is in, keeping when it was first logged', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa')]
  const [existing] = await store.fetchVehicleRecords(business)
  const saved = await store.saveVehicleRecord(
    business,
    { ...fields, commutingMiles: 120 },
    existing,
  )
  assert.deepEqual(
    writes.filter((w) => w[0] === 'update'),
    [['update', 2]],
  )
  assert.equal(rows[0][5], 120)
  assert.equal(rows[0][11], '2026-01-01T00:00:00.000Z', 'Logged At is never overwritten')
  assert.notEqual(saved.editedAt, '')
})

test('a row that moved is found again by its ID, and that row is the one changed', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa')]
  const [existing] = await store.fetchVehicleRecords(business)
  rows.unshift(sheetRow({ ...fields, vehicle: 'Truck' }, 'cccccccc')) // someone sorted or inserted
  await store.saveVehicleRecord(business, { ...fields, commutingMiles: 7 }, existing)
  assert.equal(rows[1][5], 7, 'the CR-V row, now second')
  assert.equal(rows[0][1], 'Truck')
  assert.equal(rows[0][5], 0, 'the truck row is untouched')
})

test('a row someone changed in the Sheet meanwhile is not written over', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa')]
  const [existing] = await store.fetchVehicleRecords(business)
  rows[0][5] = 99 // their edit
  await assert.rejects(
    () => store.saveVehicleRecord(business, { ...fields, notes: 'mine' }, existing),
    RowChangedError,
  )
  assert.equal(rows[0][5], 99)
  assert.equal(writes.filter((w) => w[0] === 'update').length, 0)
})

test('a row deleted in the Sheet meanwhile is reported, not recreated', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa')]
  const [existing] = await store.fetchVehicleRecords(business)
  rows = []
  await assert.rejects(
    () => store.saveVehicleRecord(business, fields, existing),
    /no longer in your Sheet/,
  )
  assert.equal(rows.length, 0)
})

test('changing a record into one that already exists is refused', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa'), sheetRow({ ...fields, vehicle: 'Truck' }, 'bbbbbbbb')]
  const [crv] = (await store.fetchVehicleRecords(business)).filter(
    (r) => r.fields.vehicle === 'Honda CR-V',
  )
  await assert.rejects(
    () => store.saveVehicleRecord(business, { ...fields, vehicle: 'Truck' }, crv),
    /already a record for Truck/,
  )
})

test('deleting removes the row it is in; one already gone is done; one changed is left alone', async () => {
  rows = [sheetRow(fields, 'aaaaaaaa'), sheetRow({ ...fields, vehicle: 'Truck' }, 'bbbbbbbb')]
  const records = await store.fetchVehicleRecords(business)
  const truck = records.find((r) => r.fields.vehicle === 'Truck')
  await store.deleteVehicleRecord(business, truck)
  assert.equal(rows.length, 1)
  await store.deleteVehicleRecord(business, truck) // already gone
  assert.equal(rows.length, 1)

  const [crv] = await store.fetchVehicleRecords(business)
  rows[0][5] = 5
  await assert.rejects(() => store.deleteVehicleRecord(business, crv), RowChangedError)
  assert.equal(rows.length, 1)
})
