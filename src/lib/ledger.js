import { ENTRY_ID_LENGTH, makeId, shortId } from './id.js'
import { buildRow } from './entry-format.js'
import { takesFiles } from './entry-types.js'
import { isEnabled } from './modules.js'
import { addEvidence, evidenceFolderId, trashEvidence } from './evidence.js'
import { driveRefFromUrl } from './attachments.js'
import {
  EXPENSE_HEADERS,
  INCOME_HEADERS,
  MILEAGE_HEADERS,
  tabExists,
  fetchColumn,
  fetchRow,
  fetchTabValues,
  updateTabRow,
  deleteTabRow,
} from './google-api.js'

//
// Column positions are looked up by header name rather than written as
// bare indexes. Three files have to agree on this layout — the header
// lists (google-api.js), the row builders (entry-format.js), and the
// parsers below — and a mismatch among them doesn't fail loudly, it
// silently shifts data into the wrong column. Looking positions up by
// name means adding or reordering a column in the headers moves every
// reader with it, and an unknown name throws at load time instead of
// reading the wrong cell later; test/entry-format.test.js pins the row
// builders to the same names.
//
function columns(headers, names) {
  return Object.fromEntries(
    Object.entries(names).map(([key, header]) => {
      const index = headers.indexOf(header)
      if (index === -1) throw new Error(`Unknown column "${header}"`)
      return [key, index]
    }),
  )
}

const EXPENSE_COL = columns(EXPENSE_HEADERS, {
  date: 'Date',
  vendor: 'Vendor / Payee',
  amount: 'Amount',
  category: 'Category',
  paymentMethod: 'Payment Method',
  description: 'Business Purpose',
  receipt: 'Receipt',
  notes: 'Notes',
  loggedAt: 'Logged At',
  entryId: 'Entry ID',
  editedAt: 'Edited At',
  noReceiptReason: 'No Receipt Reason',
  mealType: 'Meal Type',
  businessAssociates: 'Business Associates',
  travelDestination: 'Travel Destination',
  travelStart: 'Travel Start',
  travelEnd: 'Travel End',
})

const MILEAGE_COL = columns(MILEAGE_HEADERS, {
  date: 'Date',
  from: 'From',
  to: 'To',
  purpose: 'Business Purpose',
  miles: 'Miles',
  rate: 'Rate ($/mi)',
  evidence: 'Evidence',
  notes: 'Notes',
  loggedAt: 'Logged At',
  entryId: 'Entry ID',
  editedAt: 'Edited At',
  vehicle: 'Vehicle',
  odometerStart: 'Odometer Start',
  odometerEnd: 'Odometer End',
})

const INCOME_COL = columns(INCOME_HEADERS, {
  date: 'Date',
  payer: 'Payer',
  amount: 'Amount',
  kind: 'Kind',
  receivedVia: 'Received Via',
  form: 'Form Expected',
  description: 'Description',
  notes: 'Notes',
  loggedAt: 'Logged At',
  entryId: 'Entry ID',
  editedAt: 'Edited At',
})

const EXPENSE_COLUMNS = EXPENSE_HEADERS.length
const MILEAGE_COLUMNS = MILEAGE_HEADERS.length
const INCOME_COLUMNS = INCOME_HEADERS.length

function extractHyperlinkUrl(formulaCell) {
  if (!formulaCell) return null
  const match = /HYPERLINK\("([^"]+)"/i.exec(String(formulaCell))
  return match ? match[1] : null
}

// The Sheets API omits trailing empty cells from a row, so a row ending
// in blank Notes/Entry ID columns can come back shorter than the header —
// pad it back out before indexing into it by position.
function pad(row, length) {
  const out = row.slice(0, length)
  while (out.length < length) out.push('')
  return out
}

//
// An Entry ID as the Sheet hands it back. IDs are written as forced text (see
// entry-format.js), but a row written before that was a plain cell, and
// Sheets turns an all-digit ID like "00123456" into the number 123456. IDs are
// always eight characters, so padding a whole number back out recovers what it
// was; without this such a row could never be found again.
//
function idOf(cell) {
  if (cell === '' || cell === undefined || cell === null) return null
  if (typeof cell === 'number' && Number.isInteger(cell) && cell >= 0) {
    return String(cell).padStart(ENTRY_ID_LENGTH, '0')
  }
  return String(cell)
}

// An odometer cell: the number, or '' when the cell is empty (a reading of 0
// is a reading; an empty cell is none).
const reading = (cell) =>
  cell === '' || cell === undefined || cell === null ? '' : Number(cell) || 0

// Both parsers take the same row twice — `mainRow` as read with
// UNFORMATTED_VALUE (plain values) and `formulaRow` as read with FORMULA
// (the only way to recover a HYPERLINK's URL; pass [] when only the values
// were read, and `evidenceUrl` is null) — plus the row's 1-based position in
// the sheet, which edits and deletes address it by.
export function parseExpenseRow(mainRow, formulaRow, rowNumber) {
  const m = pad(mainRow, EXPENSE_COLUMNS)
  const c = EXPENSE_COL
  return {
    type: 'expense',
    tab: 'Expenses',
    rowNumber,
    id: idOf(m[c.entryId]),
    loggedAt: String(m[c.loggedAt] || ''),
    editedAt: String(m[c.editedAt] || ''),
    // The Receipt cell holds a HYPERLINK, whose plain value is its label: any
    // text there means a link exists, even when the link itself wasn't read.
    hasEvidence: Boolean(m[c.receipt]),
    evidenceUrl: extractHyperlinkUrl(pad(formulaRow, EXPENSE_COLUMNS)[c.receipt]),
    fields: {
      date: String(m[c.date] || ''),
      vendor: String(m[c.vendor] || ''),
      amount: Number(m[c.amount]) || 0,
      category: String(m[c.category] || ''),
      paymentMethod: String(m[c.paymentMethod] || ''),
      description: String(m[c.description] || ''),
      notes: String(m[c.notes] || ''),
      noReceiptReason: String(m[c.noReceiptReason] || ''),
      mealType: String(m[c.mealType] || ''),
      businessAssociates: String(m[c.businessAssociates] || ''),
      travelDestination: String(m[c.travelDestination] || ''),
      travelStart: String(m[c.travelStart] || ''),
      travelEnd: String(m[c.travelEnd] || ''),
    },
  }
}

export function parseMileageRow(mainRow, formulaRow, rowNumber) {
  const m = pad(mainRow, MILEAGE_COLUMNS)
  const c = MILEAGE_COL
  return {
    type: 'mileage',
    tab: 'Mileage',
    rowNumber,
    id: idOf(m[c.entryId]),
    loggedAt: String(m[c.loggedAt] || ''),
    editedAt: String(m[c.editedAt] || ''),
    hasEvidence: Boolean(m[c.evidence]),
    evidenceUrl: extractHyperlinkUrl(pad(formulaRow, MILEAGE_COLUMNS)[c.evidence]),
    fields: {
      date: String(m[c.date] || ''),
      from: String(m[c.from] || ''),
      to: String(m[c.to] || ''),
      purpose: String(m[c.purpose] || ''),
      miles: Number(m[c.miles]) || 0,
      rate: Number(m[c.rate]) || 0,
      notes: String(m[c.notes] || ''),
      vehicle: String(m[c.vehicle] || ''),
      odometerStart: reading(m[c.odometerStart]),
      odometerEnd: reading(m[c.odometerEnd]),
    },
  }
}

export function parseIncomeRow(mainRow, _formulaRow, rowNumber) {
  const m = pad(mainRow, INCOME_COLUMNS)
  const c = INCOME_COL
  return {
    type: 'income',
    tab: 'Income',
    rowNumber,
    id: idOf(m[c.entryId]),
    loggedAt: String(m[c.loggedAt] || ''),
    editedAt: String(m[c.editedAt] || ''),
    // Income takes no files.
    hasEvidence: false,
    evidenceUrl: null,
    fields: {
      date: String(m[c.date] || ''),
      payer: String(m[c.payer] || ''),
      amount: Number(m[c.amount]) || 0,
      kind: String(m[c.kind] || ''),
      receivedVia: String(m[c.receivedVia] || ''),
      form: String(m[c.form] || ''),
      description: String(m[c.description] || ''),
      notes: String(m[c.notes] || ''),
    },
  }
}

//
// Every entry that's actually landed in the Sheet — this is the full
// history, not the local device's recent-activity queue (outbox.js), which
// only ever holds what hasn't synced yet plus a capped recent tail. Read in
// one request per tab, as plain values: the list needs nothing the formula
// pass would add, and skipping it halves what is read (a receipt's link is
// fetched for the one row that's opened — see loadLedgerEntry). Entries come
// back newest first, with `hasEvidence` saying whether a file is linked but
// `evidenceUrl` null.
//
export async function fetchLedger(business) {
  const [expenses, mileage, income] = await Promise.all([
    fetchTabValues(business.spreadsheetId, 'Expenses', EXPENSE_COLUMNS),
    fetchTabValues(business.spreadsheetId, 'Mileage', MILEAGE_COLUMNS),
    readIncome(business),
  ])
  const entries = [
    ...expenses.map((row, i) => parseExpenseRow(row, [], i + 2)),
    ...mileage.map((row, i) => parseMileageRow(row, [], i + 2)),
    ...income.map((row, i) => parseIncomeRow(row, [], i + 2)),
  ]
    // A blank row in the middle of a tab (someone cleared one in the Sheet)
    // isn't an entry.
    .filter((e) => e.fields.date || e.id || e.loggedAt)
  return sortNewestFirst(entries)
}

// The Income tab's rows. A business that tracks income has the tab (made if it's
// missing); one that doesn't is only read if the tab is there, so entries
// logged before income was switched off still show, and a business that never
// used income never gets the tab just because its Ledger was opened.
async function readIncome(business) {
  if (!isEnabled(business, 'income') && !(await tabExists(business.spreadsheetId, 'Income'))) {
    return []
  }
  return fetchTabValues(business.spreadsheetId, 'Income', INCOME_COLUMNS)
}

// Date, newest first; entries on the same date by when they were logged.
export function sortNewestFirst(entries) {
  return [...entries].sort((a, b) =>
    a.fields.date === b.fields.date
      ? b.loggedAt.localeCompare(a.loggedAt)
      : a.fields.date < b.fields.date
        ? 1
        : -1,
  )
}

//
// The link to each entry's files, for every row at once — two columns read
// (the Entry ID and the Receipt/Evidence one, the latter in FORMULA mode, the
// only way to see a HYPERLINK's address), not a request per entry. Keyed
// `<type>:<entry id>`, or `<type>:row:<n>` for a row with no ID.
//
export async function fetchEvidenceLinks(business) {
  const links = new Map()
  for (const [type, linkColumn] of [
    ['expense', EXPENSE_COL.receipt],
    ['mileage', MILEAGE_COL.evidence],
  ]) {
    const [ids, formulas] = await Promise.all([
      fetchColumn(business.spreadsheetId, TAB_OF[type], idColumnOf(type)),
      fetchColumn(business.spreadsheetId, TAB_OF[type], linkColumn, 'FORMULA'),
    ])
    formulas.forEach((cell, i) => {
      const url = extractHyperlinkUrl(cell)
      if (url) links.set(evidenceKey(type, idOf(ids[i]), i + 2), url)
    })
  }
  return links
}

//
// What each entry's link says about how many files it has, without asking
// Drive: a lone file is linked directly, and a folder exists only once there
// are two or more (see addEvidence) — so `attachmentKind` is 'file' (one) or
// 'folder' (several). It's left off where it can't be said: no link, a link
// that isn't a Drive file or folder, or a row with no ID (its position is all
// that would match it to its link, and rows move between the two reads).
// `links` is what fetchEvidenceLinks returns. Pure, so it's tested.
//
export function withAttachmentKinds(entries, links) {
  return entries.map((e) => {
    if (!e.id || !e.hasEvidence) return e
    const ref = driveRefFromUrl(links.get(evidenceKey(e.type, e.id, e.rowNumber)))
    return ref ? { ...e, attachmentKind: ref.kind } : e
  })
}

export const evidenceKey = (type, id, rowNumber) => `${type}:${id ?? `row:${rowNumber}`}`

const TAB_OF = { expense: 'Expenses', mileage: 'Mileage', income: 'Income' }
const columnCountOf = (type) =>
  ({ expense: EXPENSE_COLUMNS, mileage: MILEAGE_COLUMNS, income: INCOME_COLUMNS })[type]
const idColumnOf = (type) =>
  ({ expense: EXPENSE_COL.entryId, mileage: MILEAGE_COL.entryId, income: INCOME_COL.entryId })[type]
const parserOf = (type) =>
  ({ expense: parseExpenseRow, mileage: parseMileageRow, income: parseIncomeRow })[type]

// The row at a position, in full — values and the hyperlink's URL. Null when
// the row has nothing in it.
async function readRow(business, type, rowNumber) {
  const { main, formulas } = await fetchRow(
    business.spreadsheetId,
    TAB_OF[type],
    rowNumber,
    columnCountOf(type),
  )
  return main.length === 0 ? null : parserOf(type)(main, formulas, rowNumber)
}

//
// One entry, in full, from the row an index entry (see fetchLedger) points at.
// This is what an edit form is opened with: fresh from the Sheet, with the
// receipt's link, rather than from a list that may be minutes old. The row is
// checked to be the entry that was asked for — if it has moved (or is gone) it
// is looked for by ID, and null means it isn't in the Sheet.
//
export async function loadLedgerEntry(business, ref) {
  if (ref.rowNumber) {
    const row = await readRow(business, ref.type, ref.rowNumber)
    if (row && (!ref.id || row.id === ref.id)) return row
  }
  return ref.id ? findLedgerEntry(business, ref.type, ref.id) : null
}

//
// One entry, found by the Entry ID its row was written with (the short id
// the outbox entry has — see syncOne). This is how the home screen asks
// "is this really in the Sheet, and where?" and gets the row's own values
// for editing. Null when no row carries that id: it was deleted, or the
// entry predates Entry IDs, or it never actually made it.
//
// Only the Entry ID column is read to look, then the one row — not the whole
// tab twice over.
//
export async function findLedgerEntry(business, type, entryId) {
  const ids = await fetchColumn(business.spreadsheetId, TAB_OF[type], idColumnOf(type))
  const index = ids.findIndex((cell) => idOf(cell) === entryId)
  if (index === -1) return null
  return readRow(business, type, index + 2)
}

const isNumber = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6
const isText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim()

// Whether two sets of an entry's fields say the same thing. The Sheet hands
// numbers back as numbers and a form holds them as typed ("12.50"), so those
// are compared as numbers; text is compared as written, minus stray spaces.
// What to compare for each kind of entry: numbers as numbers, text as written,
// and odometer readings (empty on both sides is the same; otherwise 123 and
// "123.0" are).
const COMPARED = {
  expense: {
    numeric: ['amount'],
    text: [
      'date',
      'vendor',
      'category',
      'paymentMethod',
      'description',
      'notes',
      'noReceiptReason',
      'mealType',
      'businessAssociates',
      'travelDestination',
      'travelStart',
      'travelEnd',
    ],
    readings: [],
  },
  mileage: {
    numeric: ['miles', 'rate'],
    text: ['date', 'from', 'to', 'purpose', 'notes', 'vehicle'],
    readings: ['odometerStart', 'odometerEnd'],
  },
  income: {
    numeric: ['amount'],
    text: ['date', 'payer', 'kind', 'receivedVia', 'form', 'description', 'notes'],
    readings: [],
  },
}

export function sameFields(type, a, b) {
  const { numeric, text, readings } = COMPARED[type]
  const isReading = (x, y) => {
    const blank = (v) => String(v ?? '').trim() === ''
    return blank(x) || blank(y) ? blank(x) && blank(y) : isNumber(x, y)
  }
  return (
    numeric.every((k) => isNumber(a?.[k], b?.[k])) &&
    text.every((k) => isText(a?.[k], b?.[k])) &&
    readings.every((k) => isReading(a?.[k], b?.[k]))
  )
}

export class RowGoneError extends Error {
  constructor() {
    super('This entry is no longer in your Sheet — it was deleted there')
    this.name = 'RowGoneError'
  }
}

export class RowChangedError extends Error {
  constructor() {
    super(
      'This entry was changed in the Sheet after it was opened here, so nothing was saved. Close it and open it again to see the current version.',
    )
    this.name = 'RowChangedError'
  }
}

//
// Rows can move: the user (or anyone else with access) can sort, filter,
// insert, or delete rows directly in the Sheet at any time, including
// while this app has the Ledger open. And they can be edited there. So before
// writing to or deleting a row, it's read afresh and checked to be the entry
// that was opened:
//   - looked at where it was last seen; if the Entry ID there is something
//     else (or nothing), it's found again by its ID, wherever it has gone;
//   - then compared with what was opened. If it's different, someone changed
//     it since, and writing the person's version over theirs would silently
//     lose their change — so nothing is written and the person is told.
// Returns the row as it is now (its position, and the receipt link as it now
// stands), which is what the write must use.
//
// Entries from before this app tracked an Entry ID have no ID to find them by;
// those are only checked where they were seen — still compared, so a sort that
// slid other data into that position is caught by the content not matching.
//
// This narrows the window rather than closing it — there's still a gap
// between this check returning and the write that follows it, same as
// any check-then-act sequence not wrapped in a database transaction.
// Sheets has no row-level locking primitive this app could use to close
// that gap entirely. In practice the window is a round trip, and the
// alternative (no check at all) is a silent wrong-row overwrite on
// every conflict instead of just the rare unlucky-timing one.
//
// `entry.editedAt` is compared only when the entry has one (an entry read from
// the Sheet does; one rebuilt from this device's own record doesn't).
//
export async function resolveRow(business, entry) {
  let current = null
  if (entry.rowNumber) {
    const row = await readRow(business, entry.type, entry.rowNumber)
    if (row && (entry.id ? row.id === entry.id : true)) current = row
  }
  if (!current && entry.id) current = await findLedgerEntry(business, entry.type, entry.id)
  if (!current) throw new RowGoneError()

  const unchanged =
    sameFields(entry.type, entry.fields, current.fields) &&
    (!entry.loggedAt || entry.loggedAt === current.loggedAt) &&
    (entry.editedAt === undefined || entry.editedAt === current.editedAt)
  if (!unchanged) throw new RowChangedError()
  return current
}

export async function updateLedgerEntry(business, entry, newFields, newFiles = []) {
  const current = await resolveRow(business, entry)

  // A legacy row (predating the Entry ID column) has no id yet. Since
  // saving an edit rewrites the whole row regardless, this is a natural
  // moment to backfill one rather than leaving it permanently id-less —
  // it's used consistently below for both the row and (if new files
  // are attached) the evidence filenames, so the two stay linked exactly
  // like every row created after this feature existed.
  //
  // Two easy mistakes to reintroduce here, both worth naming explicitly
  // rather than leaving to be rediscovered: computing a fresh id for the
  // filename but writing the row's *old* (null) id would produce a photo
  // whose bracketed code matches nothing in the sheet; and using the
  // *full* generated id instead of shortening it would make the sheet
  // cell and the filename show different-length codes for what's
  // supposed to be one obviously-shared identifier (every existing
  // Entry ID cell holds the short form — see id.js — and
  // buildEvidenceFilename shortens whatever id it's given regardless).
  const entryId = current.id || shortId(makeId())

  // Income takes no files; the others add theirs to what's already linked.
  const evidenceUrl = takesFiles(current.type)
    ? await addEvidence(
        evidenceFolderId(business, current.type),
        { id: entryId, type: current.type, fields: newFields },
        current.evidenceUrl,
        newFiles,
      )
    : null

  const editedAt = new Date().toISOString()
  const row = buildRow(current.type, newFields, evidenceUrl, entryId, current.loggedAt, editedAt)
  await updateTabRow(business.spreadsheetId, current.tab, current.rowNumber, row)
  return { evidenceUrl, rowNumber: current.rowNumber, editedAt }
}

//
// Removes an entry's row, and with `trashFiles` its files too (moved to the
// Drive trash, never permanently deleted). The row is checked first and the
// files go before the row: if anything fails along the way the row is still
// there, still pointing at the files, and trying again is safe — whereas
// deleting the row first would leave files nothing points to.
//
export async function deleteLedgerEntry(business, entry, { trashFiles = false } = {}) {
  const current = await resolveRow(business, entry)
  let trashed = false
  if (trashFiles && current.evidenceUrl) {
    await trashEvidence(business, current)
    trashed = true
  }
  try {
    await deleteTabRow(business.spreadsheetId, current.tab, current.rowNumber)
  } catch (err) {
    if (!trashed) throw err
    throw new Error(
      `The files were moved to the Drive trash, but the row couldn't be deleted (${err.message}). Try again — nothing else will change.`,
      { cause: err },
    )
  }
}
