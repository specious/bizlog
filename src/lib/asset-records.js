import { ASSET_HEADERS } from './record-headers.js'
import { entryCellText, textCell } from './entry-format.js'
import { ASSET_CLASSES, classOf } from './depreciation.js'

//
// The asset register: one row per thing the business bought to keep — equipment,
// a building, start-up costs, an intangible — in the Assets tab. What's deducted
// from each in a year is worked out from these (see depreciation.js); the row holds
// only what the person knows. The fields use the names the engine reads, so a
// record's `fields` can be handed to it as they are. Pure, so it's tested.
//

const idx = (name) => ASSET_HEADERS.indexOf(name)
const COL = {
  description: idx('Description'),
  class: idx('Class'),
  acquired: idx('Date Acquired'),
  placed: idx('Date Placed In Service'),
  cost: idx('Cost'),
  businessUse: idx('Business Use %'),
  section179: idx('Section 179'),
  specialAllowance: idx('Special Allowance'),
  election: idx('Election'),
  disposed: idx('Disposed On'),
  notes: idx('Notes'),
  loggedAt: idx('Logged At'),
  entryId: idx('Entry ID'),
  editedAt: idx('Edited At'),
}
export const ASSET_COLUMNS = ASSET_HEADERS.length
export const ASSET_ID_COLUMN = COL.entryId

const text = (v) => String(v ?? '').trim()
const blank = (v) => v === '' || v === undefined || v === null || text(v) === ''
const numberOrBlank = (v) => {
  if (blank(v)) return ''
  const n = Number(v)
  return Number.isFinite(n) ? n : ''
}
const dateCell = (d) => (text(d) ? `'${text(d)}` : '')

export function buildAssetRow(fields, entryId, loggedAt, editedAt = '') {
  const row = new Array(ASSET_COLUMNS).fill('')
  row[COL.description] = textCell(text(fields.description))
  row[COL.class] = textCell(fields.class)
  row[COL.acquired] = dateCell(fields.acquired)
  row[COL.placed] = dateCell(fields.placed)
  row[COL.cost] = Math.round((Number(fields.cost) || 0) * 100) / 100
  row[COL.businessUse] = numberOrBlank(fields.businessUse)
  row[COL.section179] = numberOrBlank(fields.section179)
  row[COL.specialAllowance] = textCell(fields.specialAllowance)
  row[COL.election] = textCell(fields.election)
  row[COL.disposed] = dateCell(fields.disposed)
  row[COL.notes] = textCell(text(fields.notes))
  row[COL.loggedAt] = `'${loggedAt}`
  row[COL.entryId] = entryCellText(entryId)
  row[COL.editedAt] = editedAt ? `'${editedAt}` : ''
  return row
}

export function parseAssetRow(row, rowNumber) {
  const m = [...row]
  while (m.length < ASSET_COLUMNS) m.push('')
  return {
    rowNumber,
    id: blank(m[COL.entryId]) ? null : String(m[COL.entryId]),
    loggedAt: text(m[COL.loggedAt]),
    editedAt: text(m[COL.editedAt]),
    fields: {
      description: text(m[COL.description]),
      class: text(m[COL.class]),
      acquired: text(m[COL.acquired]),
      placed: text(m[COL.placed]),
      cost: Number(m[COL.cost]) || 0,
      businessUse: numberOrBlank(m[COL.businessUse]),
      section179: numberOrBlank(m[COL.section179]),
      specialAllowance: text(m[COL.specialAllowance]),
      election: text(m[COL.election]),
      disposed: text(m[COL.disposed]),
      notes: text(m[COL.notes]),
    },
  }
}

export function sameAssetFields(a, b) {
  const num = (x, y) => (blank(x) || blank(y) ? blank(x) && blank(y) : Number(x) === Number(y))
  return (
    Number(a?.cost) === Number(b?.cost) &&
    ['businessUse', 'section179'].every((k) => num(a?.[k], b?.[k])) &&
    [
      'description',
      'class',
      'acquired',
      'placed',
      'specialAllowance',
      'election',
      'disposed',
      'notes',
    ].every((k) => text(a?.[k]) === text(b?.[k]))
  )
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

// What can't be saved, as sentences. `today` is an ISO date.
export function assetProblems(fields, today) {
  const problems = []
  if (!text(fields.description)) problems.push('Say what it is.')
  const cls = classOf(fields.class)
  if (!cls) problems.push('Pick what kind of property it is.')
  if (!(Number(fields.cost) > 0)) problems.push('Enter what it cost.')
  const when = cls?.kind === 'startup' ? 'the business began' : 'it was placed in service'
  if (!ISO.test(text(fields.placed))) problems.push(`Pick the date ${when}.`)
  else if (fields.placed > today) problems.push(`The date ${when} can’t be in the future.`)
  if (text(fields.acquired) && !ISO.test(text(fields.acquired)))
    problems.push('Pick the date it was acquired.')
  if (text(fields.acquired) && ISO.test(text(fields.placed)) && fields.acquired > fields.placed) {
    problems.push('It can’t be placed in service before it was acquired.')
  }
  const use = numberOrBlank(fields.businessUse)
  if (use !== '' && (use <= 0 || use > 100))
    problems.push('Business use is a percentage from 1 to 100.')
  const s179 = numberOrBlank(fields.section179)
  if (s179 !== '' && s179 < 0) problems.push('Section 179 can’t be negative.')
  if (s179 !== '' && s179 > Number(fields.cost || 0))
    problems.push('Section 179 can’t be more than the cost.')
  if (text(fields.disposed)) {
    if (!ISO.test(text(fields.disposed))) problems.push('Pick the date it was disposed of.')
    else if (ISO.test(text(fields.placed)) && fields.disposed < fields.placed) {
      problems.push('It can’t be disposed of before it was placed in service.')
    }
  }
  return problems
}

export { ASSET_CLASSES }

export { ASSET_HEADERS }
