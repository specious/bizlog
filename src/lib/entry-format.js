import { shortId } from './id.js'
import { sheetAmount, toCents, tripCents } from './money.js'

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
// Amounts, miles and rates go in as numbers, never as text. Under
// USER_ENTERED, Sheets reads a text "1234.50" in the spreadsheet's own locale,
// where a German or French one takes the "." for a thousands mark or the start
// of a date; a JSON number means the same thing in every locale, and the Sheet
// shows it in the viewer's own format. Amounts are rounded to whole cents on
// the way (see money.js), the same way the Ledger and the summary round them.
//
const number = (value) => Number(value) || 0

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
    fields.vendor,
    sheetAmount(toCents(fields.amount)),
    fields.category,
    fields.paymentMethod,
    fields.description || '',
    receiptUrl ? `=HYPERLINK("${receiptUrl}","Receipt")` : '',
    fields.notes || '',
    `'${loggedAt}`,
    entryCell(entryId),
    editedAt ? `'${editedAt}` : '',
    // Only an expense that has no receipt can say why; one that has a receipt
    // links it instead, so the two never contradict each other in the Sheet.
    receiptUrl ? '' : fields.noReceiptReason || '',
    fields.mealType || '',
    fields.businessAssociates || '',
    fields.travelDestination || '',
    dateCell(fields.travelStart),
    dateCell(fields.travelEnd),
  ]
}

// (fields, evidenceUrl, entryId, loggedAt, editedAt?) -> row for the Mileage tab.
export function buildMileageRow(fields, evidenceUrl, entryId, loggedAt, editedAt = '') {
  return [
    `'${fields.date}`,
    fields.from,
    fields.to,
    fields.purpose || '',
    number(fields.miles),
    number(fields.rate),
    sheetAmount(tripCents(fields)),
    evidenceUrl ? `=HYPERLINK("${evidenceUrl}","Evidence")` : '',
    fields.notes || '',
    `'${loggedAt}`,
    entryCell(entryId),
    editedAt ? `'${editedAt}` : '',
    fields.vehicle || '',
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
  const descriptor =
    item.type === 'expense' ? item.fields.vendor : `${item.fields.from} to ${item.fields.to}`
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
