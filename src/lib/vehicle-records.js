import { entryCellText, textCell } from './entry-format.js'

//
// What Schedule C, Part IV asks about a vehicle, kept one row per vehicle per
// year in the Sheet's Vehicles tab. Pure, so it's tested.
//
// The IRS asks for this on every return that claims car or truck expenses on
// line 9 (as the standard mileage rate does) without also filing Form 4562:
//
//   43   When did you place your vehicle in service for business purposes?
//   44a  Of the miles you drove it this year, how many were business,
//   44b  commuting, and
//   44c  other?
//   45   Was it available for personal use during off-duty hours?
//   46   Do you (or your spouse) have another vehicle available for personal use?
//   47a  Do you have evidence to support your deduction?
//   47b  If so, is the evidence written?
//
// Business miles come from the trips logged (the Mileage tab); the rest are
// what this record holds. "Other" isn't asked for: it's what's left of the
// year's total after business and commuting, which the odometer gives.
//

export const VEHICLE_HEADERS = [
  'Year',
  'Vehicle',
  'Placed In Service',
  'Odometer Start',
  'Odometer End',
  'Commuting Miles',
  'Available Off-Duty',
  'Other Vehicle Available',
  'Has Evidence',
  'Evidence Written',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

const col = (name) => VEHICLE_HEADERS.indexOf(name)
const COL = {
  year: col('Year'),
  vehicle: col('Vehicle'),
  placedInService: col('Placed In Service'),
  odometerStart: col('Odometer Start'),
  odometerEnd: col('Odometer End'),
  commutingMiles: col('Commuting Miles'),
  availableOffDuty: col('Available Off-Duty'),
  otherVehicle: col('Other Vehicle Available'),
  hasEvidence: col('Has Evidence'),
  evidenceWritten: col('Evidence Written'),
  notes: col('Notes'),
  loggedAt: col('Logged At'),
  entryId: col('Entry ID'),
  editedAt: col('Edited At'),
}
export const VEHICLE_COLUMNS = VEHICLE_HEADERS.length
export const VEHICLE_ID_COLUMN = COL.entryId

export const YES = 'Yes'
export const NO = 'No'

const text = (v) => String(v ?? '').trim()
const blank = (v) => v === '' || v === undefined || v === null
const numberOrBlank = (v) => {
  if (blank(v) || text(v) === '') return ''
  const n = Number(v)
  return Number.isFinite(n) ? n : ''
}
const tenth = (n) => Math.round(n * 10) / 10

// One vehicle in one year is one record; names are compared ignoring case and spaces.
export const vehicleKey = (year, vehicle) => `${Number(year)}:${text(vehicle).toLowerCase()}`
export const sameVehicleName = (a, b) => text(a).toLowerCase() === text(b).toLowerCase()

// The fields as a form holds them -> a row for the Vehicles tab.
export function buildVehicleRow(fields, entryId, loggedAt, editedAt = '') {
  const row = new Array(VEHICLE_COLUMNS).fill('')
  row[COL.year] = Number(fields.year)
  row[COL.vehicle] = textCell(text(fields.vehicle))
  row[COL.placedInService] = fields.placedInService ? `'${fields.placedInService}` : ''
  row[COL.odometerStart] = numberOrBlank(fields.odometerStart)
  row[COL.odometerEnd] = numberOrBlank(fields.odometerEnd)
  row[COL.commutingMiles] = numberOrBlank(fields.commutingMiles)
  row[COL.availableOffDuty] = fields.availableOffDuty || ''
  row[COL.otherVehicle] = fields.otherVehicle || ''
  row[COL.hasEvidence] = fields.hasEvidence || ''
  row[COL.evidenceWritten] = fields.hasEvidence === YES ? fields.evidenceWritten || '' : ''
  row[COL.notes] = textCell(text(fields.notes))
  row[COL.loggedAt] = `'${loggedAt}`
  row[COL.entryId] = entryCellText(entryId)
  row[COL.editedAt] = editedAt ? `'${editedAt}` : ''
  return row
}

// A row as the Sheet hands it back (plain values) -> the record.
export function parseVehicleRow(row, rowNumber) {
  const m = [...row]
  while (m.length < VEHICLE_COLUMNS) m.push('')
  const id = blank(m[COL.entryId]) ? null : String(m[COL.entryId])
  return {
    rowNumber,
    id,
    loggedAt: text(m[COL.loggedAt]),
    editedAt: text(m[COL.editedAt]),
    fields: {
      year: Number(m[COL.year]) || 0,
      vehicle: text(m[COL.vehicle]),
      placedInService: text(m[COL.placedInService]),
      odometerStart: numberOrBlank(m[COL.odometerStart]),
      odometerEnd: numberOrBlank(m[COL.odometerEnd]),
      commutingMiles: numberOrBlank(m[COL.commutingMiles]),
      availableOffDuty: text(m[COL.availableOffDuty]),
      otherVehicle: text(m[COL.otherVehicle]),
      hasEvidence: text(m[COL.hasEvidence]),
      evidenceWritten: text(m[COL.evidenceWritten]),
      notes: text(m[COL.notes]),
    },
  }
}

// Whether two versions of a record say the same thing (numbers as numbers).
export function sameVehicleFields(a, b) {
  const numbers = ['year', 'odometerStart', 'odometerEnd', 'commutingMiles']
  const texts = [
    'vehicle',
    'placedInService',
    'availableOffDuty',
    'otherVehicle',
    'hasEvidence',
    'evidenceWritten',
    'notes',
  ]
  const sameNumber = (x, y) =>
    blank(x) || blank(y) ? blank(x) && blank(y) : Number(x) === Number(y)
  return (
    numbers.every((k) => sameNumber(a?.[k], b?.[k])) &&
    texts.every((k) => text(a?.[k]) === text(b?.[k]))
  )
}

//
// What's wrong with a record as entered — sentences for the form, empty when
// it can be saved. `today` is an ISO date (injected so it's testable).
//
export function vehicleProblems(fields, today) {
  const problems = []
  const year = Number(fields.year)
  if (!Number.isInteger(year) || year < 1990 || year > 2100) problems.push('Pick a year.')
  if (fields.placedInService && fields.placedInService > today) {
    problems.push('The date placed in service can’t be in the future.')
  }
  const start = numberOrBlank(fields.odometerStart)
  const end = numberOrBlank(fields.odometerEnd)
  if (start !== '' && end !== '' && end < start) {
    problems.push('The odometer at the end of the year should be higher than at the start.')
  }
  const commuting = numberOrBlank(fields.commutingMiles)
  if (commuting !== '' && commuting < 0) problems.push('Commuting miles can’t be negative.')
  return problems
}

//
// Part IV as it would be filled in for one vehicle and year: the record's
// answers with the business miles from the trip log, and "other" worked out.
// `businessMiles` is the trips' total for that vehicle and year. The result
// says what's still missing (`missing`, as the form's names) and anything
// that doesn't add up (`problems`, as sentences).
//
export function partIV(fields, businessMiles) {
  const start = numberOrBlank(fields?.odometerStart)
  const end = numberOrBlank(fields?.odometerEnd)
  const total = start !== '' && end !== '' && end >= start ? tenth(end - start) : null
  const business = tenth(Number(businessMiles) || 0)
  const commuting = numberOrBlank(fields?.commutingMiles)
  const other = total === null ? null : tenth(total - business - (commuting === '' ? 0 : commuting))

  const missing = []
  if (!fields?.placedInService) missing.push('placedInService')
  if (total === null) missing.push('odometer')
  if (commuting === '') missing.push('commutingMiles')
  if (!fields?.availableOffDuty) missing.push('availableOffDuty')
  if (!fields?.otherVehicle) missing.push('otherVehicle')
  if (!fields?.hasEvidence) missing.push('hasEvidence')
  else if (fields.hasEvidence === YES && !fields.evidenceWritten) missing.push('evidenceWritten')

  const problems = []
  if (other !== null && other < 0) {
    problems.push(
      'The business and commuting miles add up to more than the odometer says the car was driven this year. Check the readings and the trips.',
    )
  }
  return {
    placedInService: fields?.placedInService || '',
    totalMiles: total,
    businessMiles: business,
    commutingMiles: commuting === '' ? null : commuting,
    otherMiles: other,
    availableOffDuty: fields?.availableOffDuty || '',
    otherVehicle: fields?.otherVehicle || '',
    hasEvidence: fields?.hasEvidence || '',
    evidenceWritten: fields?.hasEvidence === YES ? fields?.evidenceWritten || '' : '',
    missing,
    problems,
  }
}

//
// What a new year's record can start from: the most recent earlier record for
// the same vehicle. The car's date in service and the answers about it rarely
// change, and this year's odometer starts where last year's ended. Mileage and
// commuting are this year's own, so they're left blank.
//
export function suggestRecord(records, year, vehicle) {
  const earlier = records
    .filter((r) => sameVehicleName(r.fields.vehicle, vehicle) && r.fields.year < year)
    .sort((a, b) => b.fields.year - a.fields.year)[0]
  const base = { year, vehicle: text(vehicle) }
  if (!earlier) return { ...base, hasEvidence: '', evidenceWritten: '' }
  const f = earlier.fields
  return {
    ...base,
    placedInService: f.placedInService,
    odometerStart: f.odometerEnd,
    availableOffDuty: f.availableOffDuty,
    otherVehicle: f.otherVehicle,
    hasEvidence: f.hasEvidence,
    evidenceWritten: f.evidenceWritten,
  }
}
