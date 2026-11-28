import { createRecordStore, DuplicateRecordError } from './record-store.js'
import {
  VEHICLE_COLUMNS,
  VEHICLE_ID_COLUMN,
  buildVehicleRow,
  parseVehicleRow,
  sameVehicleFields,
  vehicleKey,
} from './vehicle-records.js'

//
// The Vehicles tab: one row per vehicle per year (see vehicle-records.js for
// what's in it), through the record store (see record-store.js) — which is where
// the care taken with a row that moved or changed in the Sheet lives. One vehicle
// has one record a year; a second is refused.
//
export class DuplicateVehicleError extends DuplicateRecordError {
  constructor(fields) {
    super(
      `There is already a record for ${fields.vehicle || 'this vehicle'} in ${fields.year}. Open it to change it.`,
    )
    this.name = 'DuplicateVehicleError'
  }
}

const store = createRecordStore({
  tab: 'Vehicles',
  columns: VEHICLE_COLUMNS,
  idColumn: VEHICLE_ID_COLUMN,
  parse: parseVehicleRow,
  build: buildVehicleRow,
  same: sameVehicleFields,
  // A blank row in the middle of the tab isn't a record.
  isBlank: (r) => !(r.fields.year || r.fields.vehicle || r.id),
  sort: (a, b) => b.fields.year - a.fields.year || a.fields.vehicle.localeCompare(b.fields.vehicle),
  keyOf: (f) => vehicleKey(f.year, f.vehicle),
  duplicateMessage: (f) => new DuplicateVehicleError(f).message,
})

// Every record in the Sheet, newest year first.
export const fetchVehicleRecords = store.fetch
export const saveVehicleRecord = store.save
export const deleteVehicleRecord = store.remove
