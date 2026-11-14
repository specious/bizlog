import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  VEHICLE_HEADERS,
  buildVehicleRow,
  parseVehicleRow,
  partIV,
  sameVehicleFields,
  suggestRecord,
  vehicleKey,
  vehicleProblems,
} from '../src/lib/vehicle-records.js'

const fields = {
  year: 2026,
  vehicle: 'Honda CR-V',
  placedInService: '2024-05-01',
  odometerStart: 44200,
  odometerEnd: 48561.4,
  commutingMiles: 0,
  availableOffDuty: 'Yes',
  otherVehicle: 'No',
  hasEvidence: 'Yes',
  evidenceWritten: 'Yes',
  notes: 'bought used',
}

// As the Sheets API hands a written row back: forced-text cells lose their apostrophe.
const readBack = (row) =>
  row.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c))

test('a record round-trips through a row, with the date and ID forced to text', () => {
  const row = buildVehicleRow(fields, 'a1b2c3d4', '2026-11-12T10:00:00.000Z')
  assert.equal(row.length, VEHICLE_HEADERS.length)
  assert.equal(row[VEHICLE_HEADERS.indexOf('Placed In Service')], "'2024-05-01")
  assert.equal(row[VEHICLE_HEADERS.indexOf('Entry ID')], "'a1b2c3d4")
  assert.equal(row[VEHICLE_HEADERS.indexOf('Odometer End')], 48561.4, 'a number, not text')
  const back = parseVehicleRow(readBack(row), 5)
  assert.equal(back.id, 'a1b2c3d4')
  assert.equal(back.rowNumber, 5)
  assert.equal(back.loggedAt, '2026-11-12T10:00:00.000Z')
  assert.deepEqual(back.fields, fields)
})

test('an unanswered question and a reading of zero are different things', () => {
  const row = buildVehicleRow(
    { ...fields, odometerStart: 0, commutingMiles: '', availableOffDuty: '' },
    'a1b2c3d4',
    't',
  )
  const back = parseVehicleRow(readBack(row), 2)
  assert.equal(back.fields.odometerStart, 0)
  assert.equal(back.fields.commutingMiles, '')
  assert.equal(back.fields.availableOffDuty, '')
})

test('evidence can only be written when there is evidence', () => {
  const row = buildVehicleRow(
    { ...fields, hasEvidence: 'No', evidenceWritten: 'Yes' },
    'a1b2c3d4',
    't',
  )
  assert.equal(row[VEHICLE_HEADERS.indexOf('Evidence Written')], '')
})

test('a short row, as the Sheets API trims it, still parses', () => {
  const back = parseVehicleRow([2026, 'Truck'], 3)
  assert.equal(back.fields.vehicle, 'Truck')
  assert.equal(back.fields.odometerStart, '')
  assert.equal(back.id, null)
})

test('one record per vehicle per year; names compare without case or spaces', () => {
  assert.equal(vehicleKey(2026, ' honda cr-v '), vehicleKey('2026', 'Honda CR-V'))
  assert.notEqual(vehicleKey(2026, 'Honda CR-V'), vehicleKey(2025, 'Honda CR-V'))
})

test('records are the same when their numbers and text are, however they were typed', () => {
  assert.ok(
    sameVehicleFields(fields, { ...fields, odometerStart: '44200.0', vehicle: ' Honda CR-V ' }),
  )
  assert.ok(!sameVehicleFields(fields, { ...fields, commutingMiles: 5 }))
  assert.ok(!sameVehicleFields(fields, { ...fields, odometerStart: '' }))
  assert.ok(
    sameVehicleFields({ ...fields, commutingMiles: '' }, { ...fields, commutingMiles: undefined }),
  )
})

test('what cannot be saved is said in a sentence', () => {
  const today = '2026-11-12'
  assert.deepEqual(vehicleProblems(fields, today), [])
  assert.equal(vehicleProblems({ ...fields, year: '' }, today).length, 1)
  assert.match(vehicleProblems({ ...fields, placedInService: '2027-01-01' }, today)[0], /future/)
  assert.match(vehicleProblems({ ...fields, odometerEnd: 100 }, today)[0], /higher/)
  assert.match(vehicleProblems({ ...fields, commutingMiles: -1 }, today)[0], /negative/)
})

test('Part IV: other miles are what is left of the odometer after business and commuting', () => {
  const p = partIV(fields, 3200.5)
  assert.equal(p.totalMiles, 4361.4)
  assert.equal(p.businessMiles, 3200.5)
  assert.equal(p.commutingMiles, 0)
  assert.equal(p.otherMiles, 1160.9)
  assert.deepEqual(p.missing, [])
  assert.deepEqual(p.problems, [])
})

test('Part IV: commuting miles come out of what is left', () => {
  assert.equal(partIV({ ...fields, commutingMiles: 1000 }, 3200.5).otherMiles, 160.9)
})

test('Part IV: business and commuting more than the odometer allows is called out', () => {
  const p = partIV({ ...fields, commutingMiles: 2000 }, 3200.5)
  assert.ok(p.otherMiles < 0)
  assert.equal(p.problems.length, 1)
})

test('Part IV: what is missing is listed by name, and the odometer needs both readings', () => {
  assert.deepEqual(partIV({}, 0).missing, [
    'placedInService',
    'odometer',
    'commutingMiles',
    'availableOffDuty',
    'otherVehicle',
    'hasEvidence',
  ])
  assert.deepEqual(partIV({ ...fields, odometerEnd: '' }, 10).missing, ['odometer'])
  assert.equal(partIV({ ...fields, odometerEnd: '' }, 10).otherMiles, null)
  assert.deepEqual(partIV({ ...fields, evidenceWritten: '' }, 10).missing, ['evidenceWritten'])
  assert.deepEqual(partIV({ ...fields, hasEvidence: 'No', evidenceWritten: '' }, 10).missing, [])
})

test('a new year starts from last year: same car, same answers, odometer where it left off', () => {
  const records = [
    { fields: { ...fields, year: 2025, odometerStart: 30000, odometerEnd: 44200 } },
    { fields: { ...fields, year: 2024, odometerEnd: 30000 } },
    { fields: { ...fields, year: 2025, vehicle: 'Truck', placedInService: '2020-01-01' } },
  ]
  const s = suggestRecord(records, 2026, 'honda cr-v')
  assert.equal(s.placedInService, '2024-05-01')
  assert.equal(s.odometerStart, 44200)
  assert.equal(s.availableOffDuty, 'Yes')
  assert.equal(s.commutingMiles, undefined, 'the year’s own figures are not carried over')
  assert.equal(s.odometerEnd, undefined)
})

test('a vehicle with no earlier record starts empty, and a later year is not a predecessor', () => {
  const s = suggestRecord([{ fields: { ...fields, year: 2027 } }], 2026, 'Honda CR-V')
  assert.equal(s.placedInService, undefined)
  assert.equal(s.year, 2026)
})
