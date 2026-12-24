import { shortId } from './id.js'
import { sheetAmount, toCents, tripCents } from './money.js'
import { labelOf, titleOf } from './entry-types.js'

//
// One place that defines how an entry becomes a spreadsheet row and how
// its evidence file gets named — used identically whether the entry is
// being created (outbox.js) or edited later (ledger.js), so a row never
// ends up in two subtly different shapes depending on which path wrote
// it.
//
// Dates and timestamps are written with a leading apostrophe, which
// tells Sheets "store this as literal text" even under USER_ENTERED.
// Without it, Sheets auto-detects "2026-09-19"-shaped strings as a date
// and silently converts them to its internal serial-number date type —
// fine for a human glancing at the sheet, but it means reading the value
// back later returns a different representation (a float, in whichever
// timezone Sheets feels like) than what was written. Forcing text makes
// the round trip exact, which matters once the app itself needs to read
// its own data back reliably for editing, not just append to it.
//
// An Entry ID is eight hex characters, so about one in forty is all digits —
// and "00123456" typed into a Sheet becomes the number 123456, which no longer
// matches the ID in the entry's filename or on this device, and the row can't
// be found again. Forced to text like the dates are.
const entryCell = (entryId) => (entryId ? `'${entryId}` : '')

// The same, for the other tabs that give a row an ID (see vehicle-records.js).
export const entryCellText = entryCell

//
// Free text is forced to literal text the same way, and for the same reason. A
// Sheet written with USER_ENTERED reads what it's given as if it were typed:
// a vendor called "7-11" would become a date, "=1+1" a formula, "+Cafe" or
// "@home" an error, "1/2" a fraction, "1E5" a number — and what comes back from
// the Sheet is no longer what was entered. An apostrophe in front makes the
// cell hold exactly the text, and isn't stored as part of it (one the person
// typed themselves is kept: "'tis" is written as "''tis").
//
export const textCell = (value) => {
  const text = String(value ?? '')
  return text === '' ? '' : `'${text}`
}

//
// Amounts, miles and rates go in as numbers, never as text. Under
// USER_ENTERED, Sheets reads a text "1234.50" in the spreadsheet's own locale,
// where a German or French one takes the "." for a thousands mark or the start
// of a date; a JSON number means the same thing in every locale, and the Sheet
// shows it in the viewer's own format. Amounts are rounded to whole cents on
// the way (see money.js), the same way the Ledger and the summary round them.
//
const number = (value) => Number(value) || 0

// A figure not filled in yet is an empty cell, not a 0 that reads as a fact.
const isBlank = (value) =>
  value === '' || value === undefined || value === null || !Number.isFinite(Number(value))
const amountCell = (value) => (isBlank(value) ? '' : sheetAmount(toCents(value)))

// A date that may not apply: forced text like the others, or an empty cell.
const dateCell = (date) => (date ? `'${date}` : '')

// An odometer reading is a real number when given and an empty cell when not —
// not a 0, which would read as a car that has never moved.
const odometerCell = (value) => {
  const n = Number(value)
  return value === '' || value === undefined || value === null || !Number.isFinite(n) ? '' : n
}

// (fields, receiptUrl, entryId, loggedAt, editedAt?) -> row for the Expenses tab.
export function buildExpenseRow(fields, receiptUrl, entryId, loggedAt, editedAt = '') {
  return [
    `'${fields.date}`,
    textCell(fields.vendor),
    amountCell(fields.amount),
    textCell(fields.category),
    textCell(fields.paymentMethod),
    textCell(fields.description),
    receiptUrl ? `=HYPERLINK("${receiptUrl}","Receipt")` : '',
    textCell(fields.notes),
    `'${loggedAt}`,
    entryCell(entryId),
    editedAt ? `'${editedAt}` : '',
    // Only an expense that has no receipt can say why; one that has a receipt
    // links it instead, so the two never contradict each other in the Sheet.
    receiptUrl ? '' : textCell(fields.noReceiptReason),
    textCell(fields.mealType),
    textCell(fields.businessAssociates),
    textCell(fields.travelDestination),
    dateCell(fields.travelStart),
    dateCell(fields.travelEnd),
  ]
}

// The row for an entry of any type (see entry-types.js).
export function buildRow(type, fields, evidenceUrl, entryId, loggedAt, editedAt = '') {
  switch (type) {
    case 'expense':
      return buildExpenseRow(fields, evidenceUrl, entryId, loggedAt, editedAt)
    case 'mileage':
      return buildMileageRow(fields, evidenceUrl, entryId, loggedAt, editedAt)
    case 'income':
      return buildIncomeRow(fields, entryId, loggedAt, editedAt)
    default:
      throw new Error(`Unknown entry type "${type}"`)
  }
}

// (fields, entryId, loggedAt, editedAt?) -> row for the Income tab. Income takes
// no files, so there's no link to write.
export function buildIncomeRow(fields, entryId, loggedAt, editedAt = '') {
  return [
    `'${fields.date}`,
    textCell(fields.payer),
    amountCell(fields.amount),
    textCell(fields.kind),
    textCell(fields.receivedVia),
    textCell(fields.form),
    textCell(fields.description),
    textCell(fields.notes),
    `'${loggedAt}`,
    entryCell(entryId),
    editedAt ? `'${editedAt}` : '',
  ]
}

// (fields, evidenceUrl, entryId, loggedAt, editedAt?) -> row for the Mileage tab.
export function buildMileageRow(fields, evidenceUrl, entryId, loggedAt, editedAt = '') {
  return [
    `'${fields.date}`,
    textCell(fields.from),
    textCell(fields.to),
    textCell(fields.purpose),
    isBlank(fields.miles) ? '' : number(fields.miles),
    number(fields.rate),
    isBlank(fields.miles) ? '' : sheetAmount(tripCents(fields)),
    evidenceUrl ? `=HYPERLINK("${evidenceUrl}","Evidence")` : '',
    textCell(fields.notes),
    `'${loggedAt}`,
    entryCell(entryId),
    editedAt ? `'${editedAt}` : '',
    textCell(fields.vehicle),
    odometerCell(fields.odometerStart),
    odometerCell(fields.odometerEnd),
  ]
}

//
// The filename an evidence file gets in Drive: date, a short human
// descriptor, and the same short id that sits in the sheet row's
// "Entry ID" column — so matching a file to its row (or back) is just
// reading the bracketed code, never guesswork or cross-referencing by
// approximate date and vendor.
//
// An entry with several files keeps them together in a folder named
// buildEvidenceFolderName (the same name, minus the extension), and each
// file inside takes a " (n)" suffix so they sort in the order they were
// attached. `index` is that 1-based n; omit it for a lone file.
//
function evidenceBaseName(item) {
  const id = shortId(item.id)
  // A file is named once, when it's uploaded, so an entry with no name yet is
  // called by its kind rather than by a placeholder that would outlive it.
  const f = item.fields
  const named =
    item.type === 'mileage' ? f.from && f.to : item.type === 'income' ? f.payer : f.vendor
  const descriptor = named ? titleOf(item, 'to') : labelOf(item.type)
  const safeDescriptor = String(descriptor || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return `${item.fields.date} ${safeDescriptor} [${id}]`
}

export function buildEvidenceFolderName(item) {
  return evidenceBaseName(item)
}

export function buildEvidenceFilename(item, file, index) {
  const extMatch = /\.[^.]+$/.exec(file?.name || '')
  const ext = extMatch ? extMatch[0] : '.jpg'
  const suffix = index ? ` (${index})` : ''
  return `${evidenceBaseName(item)}${suffix}${ext}`
}
