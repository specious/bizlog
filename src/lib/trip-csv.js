import {
  detectDateOrder,
  detectDelimiter,
  parseAmount,
  parseCsv,
  parseDate,
} from './statement-csv.js'

//
// Reading a mileage log exported as CSV: from a mileage app (MileIQ, Everlance,
// Stride and the like), a spreadsheet, or anything else that has a row for each
// drive. As with a bank statement (see statement-csv.js) the files agree on
// nothing — names of columns, whether there's a header, how a date is written,
// miles or kilometres — so this guesses from the file, says what it guessed, and
// takes the person's correction for each guess. It reads; it never decides what
// counts as business driving (a file's own Business/Personal column is passed on
// as information, nothing more). Pure, so it's tested.
//

export const MAX_TRIP_LINES = 5000
export const KM_TO_MILES = 0.621371

const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// Header names for each role, most wanted first (see statement-csv.js).
const ROLE_PATTERNS = {
  date: [
    /^(trip\s+)?date$/,
    /^(start|departure|begin)\s+date(\s?time)?$/,
    /^date\s?time$/,
    /^(start|departure)\s+time$/,
    /\bdate\b/,
  ],
  from: [
    /^(from|start|origin|departure)$/,
    /^(from|start|origin|departure)\s+(location|address|place|point)$/,
    /(start|origin|departure|from).*(location|address|place)/,
  ],
  to: [
    /^(to|end|destination|arrival)$/,
    /^(to|end|destination|arrival)\s+(location|address|place|point)$/,
    /(end|destination|arrival|to).*(location|address|place)/,
  ],
  miles: [
    /^(miles|mileage|distance|trip miles|total miles|business miles)$/,
    /^(distance|miles)\s*\(?(mi|miles|km)?\)?$/,
    /\bmiles?\b|\bmileage\b|\bdistance\b/,
    /^(km|kilometers?|kilometres?)$/,
  ],
  purpose: [
    /^(business\s+)?purpose$/,
    /^(reason|description|trip purpose|client|customer|job)$/,
    /purpose|reason/,
  ],
  vehicle: [/^(vehicle|car|auto)(\s+name)?$/, /vehicle/],
  odometerStart: [
    /^(odometer|odo)\s+(start|begin|from|reading start)$/,
    /(start|begin).*odometer|odometer.*(start|begin)/,
  ],
  odometerEnd: [
    /^(odometer|odo)\s+(end|stop|finish|to)$/,
    /(end|stop|finish).*odometer|odometer.*(end|stop|finish)/,
  ],
  category: [/^(category|classification|trip type|type|business or personal)$/],
}

const ROLES = Object.keys(ROLE_PATTERNS)

function findColumn(headers, role) {
  for (const pattern of ROLE_PATTERNS[role]) {
    const index = headers.findIndex((h) => pattern.test(h))
    if (index !== -1) return index
  }
  return -1
}

// The first of the opening rows that names a date and a distance.
function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const headers = rows[i].cells.map(norm)
    if (headers.length < 3) continue
    if (findColumn(headers, 'date') !== -1 && findColumn(headers, 'miles') !== -1) return i
  }
  return -1
}

// Without a header: the column that's mostly dates, the first that's mostly
// numbers, then the first words columns as from, to and purpose.
function guessColumns(rows) {
  const sample = rows.slice(0, 40)
  const width = Math.max(0, ...sample.map((r) => r.cells.length))
  const order = detectDateOrder(sample.map((r) => r.cells.join(' ')))
  const share = (test) =>
    Array.from({ length: width }, (_, c) => {
      const filled = sample.filter((r) => String(r.cells[c] ?? '').trim() !== '')
      return filled.length === 0 ? 0 : filled.filter((r) => test(r.cells[c])).length / filled.length
    })
  const dates = share((v) => parseDate(v, order) !== null)
  const numbers = share((v) => parseAmount(String(v).replace(/\s*(mi|miles|km)\.?$/i, '')) !== null)
  const date = dates.findIndex((s) => s >= 0.8)
  const miles = numbers.findIndex((s, c) => c !== date && s >= 0.8)
  const words = []
  for (let c = 0; c < width; c++) if (c !== date && c !== miles && numbers[c] < 0.5) words.push(c)
  const none = Object.fromEntries(ROLES.map((r) => [r, -1]))
  return { ...none, date, miles, from: words[0] ?? -1, to: words[1] ?? -1, purpose: words[2] ?? -1 }
}

// A distance cell as a number of miles or kilometres, or null: "12.4", "12.4 mi",
// "1,204.5". Zero and negative aren't distances.
export function parseDistance(text) {
  const cents = parseAmount(
    String(text ?? '').replace(/\s*(mi|miles?|km|kilomet(er|re)s?)\.?$/i, ''),
  )
  return cents === null || cents <= 0 ? null : cents / 100
}

// An odometer cell: the reading, or '' when there isn't one.
function parseReading(text) {
  const cents = parseAmount(text)
  return cents === null || cents < 0 ? '' : String(cents / 100)
}

// A file's own word for whether a drive was for business: true, false, or null
// when it says something else or nothing.
export function businessFlag(text) {
  const s = String(text ?? '').trim()
  if (/^(business|work|biz|b)$/i.test(s)) return true
  if (/^(personal|private|home|p)$/i.test(s)) return false
  return null
}

const toMiles = (distance, unit) =>
  unit === 'km' ? Math.round(distance * KM_TO_MILES * 10) / 10 : Math.round(distance * 100) / 100

//
// Reads a mileage log's text into its trips.
//
// `overrides` is what the person corrected: { columns: { date, from, to, miles,
// purpose, vehicle, odometerStart, odometerEnd, category } (indexes, -1 for
// none), unit: 'miles' | 'km', dateOrder }.
//
// Returns { ok, problem, headers, columns, dateOrder, unit, trips, unreadable,
// delimiter, hasCategory }. Each trip is { line, date, from, to, miles, purpose,
// vehicle, odometerStart, odometerEnd, business } — `business` being what the
// file's category column says (true, false) or null. `unreadable` counts rows
// with no usable date or distance, which are left out and said so.
//
export function readTrips(text, overrides = {}) {
  const delimiter = detectDelimiter(text)
  const rows = parseCsv(text, delimiter)
  const none = Object.fromEntries(ROLES.map((r) => [r, -1]))
  const empty = (problem, extra = {}) => ({
    ok: false,
    problem,
    headers: [],
    columns: none,
    dateOrder: 'mdy',
    unit: 'miles',
    trips: [],
    unreadable: 0,
    delimiter,
    hasCategory: false,
    ...extra,
  })
  if (rows.length === 0) return empty('The file has nothing in it.')

  const headerRow = findHeaderRow(rows)
  const hasHeader = headerRow !== -1
  const dataRows = rows.slice(hasHeader ? headerRow + 1 : 0)
  const width = Math.max(...rows.map((r) => r.cells.length))
  const headers = hasHeader
    ? rows[headerRow].cells.map((h) => h.trim())
    : Array.from({ length: width }, (_, i) => `Column ${i + 1}`)

  let columns = hasHeader
    ? Object.fromEntries(ROLES.map((role) => [role, findColumn(headers.map(norm), role)]))
    : guessColumns(dataRows)
  columns = { ...columns, ...overrides.columns }

  if (columns.date === -1 || columns.miles === -1) {
    return empty(
      columns.date === -1
        ? 'Bizlog couldn’t tell which column holds the date.'
        : 'Bizlog couldn’t tell which column holds the distance.',
      { headers, columns },
    )
  }

  // Kilometres, from the file's own words for its distance column.
  const named = norm(headers[columns.miles])
  const unit = overrides.unit ?? (/\bkm\b|kilomet/.test(named) ? 'km' : 'miles')
  const dateOrder =
    overrides.dateOrder ?? detectDateOrder(dataRows.map((r) => r.cells[columns.date]))
  const cell = (row, role) =>
    columns[role] === -1 ? '' : String(row.cells[columns[role]] ?? '').trim()

  const trips = []
  let unreadable = 0
  for (const row of dataRows) {
    const date = parseDate(row.cells[columns.date], dateOrder)
    const distance = parseDistance(row.cells[columns.miles])
    if (date === null || distance === null) {
      unreadable++
      continue
    }
    trips.push({
      line: row.line,
      date,
      from: cell(row, 'from'),
      to: cell(row, 'to'),
      miles: toMiles(distance, unit),
      purpose: cell(row, 'purpose'),
      vehicle: cell(row, 'vehicle'),
      odometerStart: columns.odometerStart === -1 ? '' : parseReading(cell(row, 'odometerStart')),
      odometerEnd: columns.odometerEnd === -1 ? '' : parseReading(cell(row, 'odometerEnd')),
      business: columns.category === -1 ? null : businessFlag(cell(row, 'category')),
    })
  }

  if (trips.length === 0) {
    return empty('Bizlog found no rows with both a date and a distance.', {
      headers,
      columns,
      dateOrder,
      unit,
      unreadable,
    })
  }
  if (trips.length > MAX_TRIP_LINES) {
    return empty(
      `That’s ${trips.length.toLocaleString('en-US')} trips, more than Bizlog reads at once (${MAX_TRIP_LINES.toLocaleString('en-US')}). Export a shorter date range.`,
      { headers, columns },
    )
  }

  trips.sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)
  return {
    ok: true,
    problem: null,
    headers,
    columns,
    dateOrder,
    unit,
    trips,
    unreadable,
    delimiter,
    hasCategory: columns.category !== -1 && trips.some((t) => t.business !== null),
  }
}
