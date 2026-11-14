import { makeId, shortId } from './id.js'
import { RowChangedError, RowGoneError } from './ledger.js'
import {
  VEHICLE_COLUMNS,
  VEHICLE_ID_COLUMN,
  buildVehicleRow,
  parseVehicleRow,
  sameVehicleFields,
  vehicleKey,
} from './vehicle-records.js'
import {
  appendRow,
  deleteTabRow,
  ensureVehiclesTab,
  fetchColumn,
  fetchRow,
  fetchTabValues,
  updateTabRow,
} from './google-api.js'

//
// The Vehicles tab: one row per vehicle per year (see vehicle-records.js for
// what's in it). These are year-end records rather than something logged in a
// car park, so unlike an expense they're written straight to the Sheet — the
// form needs a connection and a sign-in, and says so — but with the same care
// the Ledger takes with a row someone else may have moved or changed:
//   - a row is found again by its Entry ID wherever it has gone;
//   - before it's written over or deleted, it's compared with what was opened,
//     and if it's different nothing is touched;
//   - a record that already exists for the same vehicle and year isn't added
//     a second time (which is also what makes a retry after a lost response safe).
// Pure parsing and comparison live in vehicle-records.js, where they're tested.
//

const sortRecords = (records) =>
  records.sort(
    (a, b) => b.fields.year - a.fields.year || a.fields.vehicle.localeCompare(b.fields.vehicle),
  )

// Every record in the Sheet, newest year first. Makes the tab if the Sheet
// is from before there was one.
export async function fetchVehicleRecords(business) {
  await ensureVehiclesTab(business.spreadsheetId)
  const rows = await fetchTabValues(business.spreadsheetId, 'Vehicles', VEHICLE_COLUMNS)
  return sortRecords(
    rows
      .map((row, i) => parseVehicleRow(row, i + 2))
      // A blank row in the middle of the tab isn't a record.
      .filter((r) => r.fields.year || r.fields.vehicle || r.id),
  )
}

// The row a record is in now, found by position and then by ID, and checked
// to be unchanged since it was opened. Throws RowGoneError / RowChangedError.
async function resolve(business, existing) {
  let current = null
  if (existing.rowNumber) {
    const { main } = await fetchRow(
      business.spreadsheetId,
      'Vehicles',
      existing.rowNumber,
      VEHICLE_COLUMNS,
    )
    if (main.length > 0) {
      const row = parseVehicleRow(main, existing.rowNumber)
      if (row.id === existing.id) current = row
    }
  }
  if (!current) {
    const ids = await fetchColumn(business.spreadsheetId, 'Vehicles', VEHICLE_ID_COLUMN)
    const index = ids.findIndex((cell) => String(cell) === existing.id)
    if (index === -1) throw new RowGoneError()
    const { main } = await fetchRow(business.spreadsheetId, 'Vehicles', index + 2, VEHICLE_COLUMNS)
    current = parseVehicleRow(main, index + 2)
  }
  const unchanged =
    sameVehicleFields(existing.fields, current.fields) &&
    (existing.editedAt === undefined || existing.editedAt === current.editedAt)
  if (!unchanged) throw new RowChangedError()
  return current
}

export class DuplicateVehicleError extends Error {
  constructor(fields) {
    super(
      `There is already a record for ${fields.vehicle || 'this vehicle'} in ${fields.year}. Open it to change it.`,
    )
    this.name = 'DuplicateVehicleError'
  }
}

//
// Adds a record, or (with `existing`, a record as read) changes one. Returns
// the record as saved.
//
export async function saveVehicleRecord(business, fields, existing = null) {
  const now = new Date().toISOString()
  if (existing) {
    const current = await resolve(business, existing)
    const clash = (await fetchVehicleRecords(business)).find(
      (r) =>
        r.id !== existing.id &&
        vehicleKey(r.fields.year, r.fields.vehicle) === vehicleKey(fields.year, fields.vehicle),
    )
    if (clash) throw new DuplicateVehicleError(fields)
    await updateTabRow(
      business.spreadsheetId,
      'Vehicles',
      current.rowNumber,
      buildVehicleRow(fields, existing.id, existing.loggedAt || current.loggedAt, now),
    )
    return { ...existing, rowNumber: current.rowNumber, editedAt: now, fields }
  }

  const same = (await fetchVehicleRecords(business)).find(
    (r) => vehicleKey(r.fields.year, r.fields.vehicle) === vehicleKey(fields.year, fields.vehicle),
  )
  if (same) {
    // The same thing saved again — an earlier attempt got through and its
    // answer was lost — is the record that's already there, not a clash.
    if (sameVehicleFields(same.fields, fields)) return same
    throw new DuplicateVehicleError(fields)
  }
  const id = shortId(makeId())
  await appendRow(business.spreadsheetId, 'Vehicles', buildVehicleRow(fields, id, now))
  return { id, rowNumber: null, loggedAt: now, editedAt: '', fields }
}

// Deletes a record, if it's still the one that was opened. One already gone is done.
export async function deleteVehicleRecord(business, existing) {
  let current
  try {
    current = await resolve(business, existing)
  } catch (err) {
    if (err instanceof RowGoneError) return
    throw err
  }
  await deleteTabRow(business.spreadsheetId, 'Vehicles', current.rowNumber)
}
