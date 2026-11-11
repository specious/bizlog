import { makeId, shortId } from './id.js'
import { buildExpenseRow, buildMileageRow } from './entry-format.js'
import { addEvidence, evidenceFolderId, trashEvidence } from './evidence.js'
import {
  EXPENSE_HEADERS,
  MILEAGE_HEADERS,
  colLetter,
  fetchTabRows,
  updateTabRow,
  deleteTabRow,
  getValues,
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
})

const EXPENSE_COLUMNS = EXPENSE_HEADERS.length
const MILEAGE_COLUMNS = MILEAGE_HEADERS.length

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

// Both parsers take the same row twice — `mainRow` as read with
// UNFORMATTED_VALUE (plain values) and `formulaRow` as read with FORMULA
// (the only way to recover a HYPERLINK's URL) — plus the row's 1-based
// position in the sheet, which edits and deletes address it by.
export function parseExpenseRow(mainRow, formulaRow, rowNumber) {
  const m = pad(mainRow, EXPENSE_COLUMNS)
  const c = EXPENSE_COL
  return {
    type: 'expense',
    tab: 'Expenses',
    rowNumber,
    id: m[c.entryId] || null,
    loggedAt: String(m[c.loggedAt] || ''),
    evidenceUrl: extractHyperlinkUrl(pad(formulaRow, EXPENSE_COLUMNS)[c.receipt]),
    fields: {
      date: String(m[c.date] || ''),
      vendor: String(m[c.vendor] || ''),
      amount: Number(m[c.amount]) || 0,
      category: String(m[c.category] || ''),
      paymentMethod: String(m[c.paymentMethod] || ''),
      description: String(m[c.description] || ''),
      notes: String(m[c.notes] || ''),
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
    id: m[c.entryId] || null,
    loggedAt: String(m[c.loggedAt] || ''),
    evidenceUrl: extractHyperlinkUrl(pad(formulaRow, MILEAGE_COLUMNS)[c.evidence]),
    fields: {
      date: String(m[c.date] || ''),
      from: String(m[c.from] || ''),
      to: String(m[c.to] || ''),
      purpose: String(m[c.purpose] || ''),
      miles: Number(m[c.miles]) || 0,
      rate: Number(m[c.rate]) || 0,
      notes: String(m[c.notes] || ''),
    },
  }
}

//
// Every entry that's actually landed in the Sheet — this is the full
// history, not the local device's recent-activity queue (outbox.js),
// which only ever holds what hasn't synced yet plus a capped recent
// tail. Fetched fresh every time the Ledger view opens or refreshes;
// nothing here is cached client-side between visits.
//
export async function fetchLedger(business) {
  const [expenses, mileage] = await Promise.all([
    fetchTabRows(business.spreadsheetId, 'Expenses', EXPENSE_COLUMNS),
    fetchTabRows(business.spreadsheetId, 'Mileage', MILEAGE_COLUMNS),
  ])
  const expenseEntries = expenses.main.map((row, i) =>
    parseExpenseRow(row, expenses.formulas[i] || [], i + 2),
  )
  const mileageEntries = mileage.main.map((row, i) =>
    parseMileageRow(row, mileage.formulas[i] || [], i + 2),
  )
  return [...expenseEntries, ...mileageEntries].sort((a, b) =>
    a.fields.date === b.fields.date
      ? b.loggedAt.localeCompare(a.loggedAt)
      : a.fields.date < b.fields.date
        ? 1
        : -1,
  )
}

//
// One entry, found by the Entry ID its row was written with (the short id
// the outbox entry has — see syncOne). This is how the home screen asks
// "is this really in the Sheet, and where?" and gets the row's own values
// for editing. Null when no row carries that id: it was deleted, or the
// entry predates Entry IDs, or it never actually made it.
//
export async function findLedgerEntry(business, type, entryId) {
  const isExpense = type === 'expense'
  const tab = isExpense ? 'Expenses' : 'Mileage'
  const { main, formulas } = await fetchTabRows(
    business.spreadsheetId,
    tab,
    isExpense ? EXPENSE_COLUMNS : MILEAGE_COLUMNS,
  )
  const idColumn = isExpense ? EXPENSE_COL.entryId : MILEAGE_COL.entryId
  const index = main.findIndex((row) => String(row[idColumn] ?? '') === entryId)
  if (index === -1) return null
  return (isExpense ? parseExpenseRow : parseMileageRow)(
    main[index],
    formulas[index] || [],
    index + 2,
  )
}

//
// Rows can move: the user (or anyone else with access) can sort, filter,
// insert, or delete rows directly in the Sheet at any time, including
// while this app has the Ledger open. Before writing to a row this app
// last saw at a given position, it re-reads just that row's Entry ID
// cell to confirm the row is still what it thinks it is — cheap (one
// cell), and it turns "silently overwrote a stranger's row" into a clear
// error asking the user to refresh instead.
//
// Entries from before this app tracked an Entry ID have nothing to check
// against; those proceed on the older, position-only assumption.
//
// This narrows the window rather than closing it — there's still a gap
// between this check returning and the write that follows it, same as
// any check-then-act sequence not wrapped in a database transaction.
// Sheets has no row-level locking primitive this app could use to close
// that gap entirely. In practice the window is one HTTP round trip, and
// the alternative (no check at all) is a silent wrong-row overwrite on
// every conflict instead of just the rare unlucky-timing one.
//
async function verifyRowUnmoved(business, entry) {
  if (!entry.id) return true
  const idIndex = entry.type === 'expense' ? EXPENSE_COL.entryId : MILEAGE_COL.entryId
  const idColumn = colLetter(idIndex + 1)
  const values = await getValues(
    business.spreadsheetId,
    `${entry.tab}!${idColumn}${entry.rowNumber}`,
    'UNFORMATTED_VALUE',
  )
  return (values?.[0]?.[0] || null) === entry.id
}

const ROW_MOVED_MESSAGE =
  'This entry has moved in the Sheet since it was loaded — refresh and try again'

export async function updateLedgerEntry(business, entry, newFields, newFiles = []) {
  if (!(await verifyRowUnmoved(business, entry))) throw new Error(ROW_MOVED_MESSAGE)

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
  const entryId = entry.id || shortId(makeId())

  const evidenceUrl = await addEvidence(
    evidenceFolderId(business, entry.type),
    { id: entryId, type: entry.type, fields: newFields },
    entry.evidenceUrl,
    newFiles,
  )

  const editedAt = new Date().toISOString()
  const row =
    entry.type === 'expense'
      ? buildExpenseRow(newFields, evidenceUrl, entryId, entry.loggedAt, editedAt)
      : buildMileageRow(newFields, evidenceUrl, entryId, entry.loggedAt, editedAt)
  await updateTabRow(business.spreadsheetId, entry.tab, entry.rowNumber, row)
  return { evidenceUrl }
}

//
// Removes an entry's row, and with `trashFiles` its files too (moved to the
// Drive trash, never permanently deleted). The row is checked first and the
// files go before the row: if anything fails along the way the row is still
// there, still pointing at the files, and trying again is safe — whereas
// deleting the row first would leave files nothing points to.
//
export async function deleteLedgerEntry(business, entry, { trashFiles = false } = {}) {
  if (!(await verifyRowUnmoved(business, entry))) throw new Error(ROW_MOVED_MESSAGE)
  let trashed = false
  if (trashFiles && entry.evidenceUrl) {
    await trashEvidence(business, entry)
    trashed = true
  }
  try {
    await deleteTabRow(business.spreadsheetId, entry.tab, entry.rowNumber)
  } catch (err) {
    if (!trashed) throw err
    throw new Error(
      `The files were moved to the Drive trash, but the row couldn't be deleted (${err.message}). Try again — nothing else will change.`,
      { cause: err },
    )
  }
}
