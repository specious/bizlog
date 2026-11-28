import { getAccessToken } from './google-auth.js'
import { makeId } from './id.js'
import { classifyFailure, fetchWithRetry } from './retry.js'
import { noteServerDate } from './clock.js'
import {
  ASSET_HEADERS,
  HOME_OFFICE_HEADERS,
  TAX_PAYMENT_HEADERS,
  TAX_YEAR_HEADERS,
  VEHICLE_HEADERS,
} from './record-headers.js'
import { checkHeaders, SheetColumnsError } from './sheet-schema.js'

export const EXPENSE_HEADERS = [
  'Date',
  'Vendor / Payee',
  'Amount',
  'Category',
  'Payment Method',
  'Business Purpose',
  'Receipt',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
  // Why an expense has no receipt, when the IRS asks for one and there isn't
  // one to be had (see receipts.js). Empty for nearly every row.
  'No Receipt Reason',
  // What the IRS asks about for a meal: who it was with, or that it was on a
  // trip away from home (see expense-details.js). Empty for everything but meals.
  'Meal Type',
  'Business Associates',
  // Where and when, for travel away from home — and for the meals on it.
  'Travel Destination',
  'Travel Start',
  'Travel End',
]

export const MILEAGE_HEADERS = [
  'Date',
  'From',
  'To',
  'Business Purpose',
  'Miles',
  'Rate ($/mi)',
  'Amount',
  'Evidence',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
  // Which car, when there's more than one, and what its odometer read at each
  // end of the trip (see mileage-log.js). Empty unless the person fills them in.
  'Vehicle',
  'Odometer Start',
  'Odometer End',
]

// What was received, from whom, and what the payer is expected to report it on
// (see income.js). No Receipt/Evidence column: income takes no files.
export const INCOME_HEADERS = [
  'Date',
  'Payer',
  'Amount',
  'Kind',
  'Received Via',
  'Form Expected',
  'Description',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

const REQUEST_TIMEOUT_MS = 30000
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder'
export const EXPENSES_FOLDER_NAME = 'Expenses'
export const TRIPS_FOLDER_NAME = 'Trips'
export const HOME_FOLDER_NAME = 'Bizlog'

// What a business's folder and Sheet are called in Drive, from its name. One
// place, because renaming a business (rename-business.js) has to recognise
// the names that setting it up gave them.
export const folderNameFor = (businessName) => businessName
export const sheetTitleFor = (businessName) => `Bizlog — ${businessName}`

async function extractErrorMessage(res) {
  const bodyText = await res.text().catch(() => '')
  try {
    const parsed = JSON.parse(bodyText)
    return parsed?.error?.message || bodyText
  } catch {
    return bodyText
  }
}

// One try at a request, the way fetchWithRetry wants it: a token fetched fresh
// (a retry may come after a minute's wait), a timeout, and a failure to get an
// answer at all labelled as such. Both labels also mark the error `transient`,
// which tells the outbox it's trouble that passes.
function attempt(url, fetchOptions, timeoutMs) {
  return async () => {
    const token = await getAccessToken()
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const sentAt = Date.now()
      const response = await fetch(url, {
        ...fetchOptions,
        headers: { ...(fetchOptions.headers || {}), Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
      // Google's time, from the response, against this device's (see clock.js).
      noteServerDate(sentAt, Date.now(), response)
      return response
    } catch (err) {
      if (err.name === 'AbortError') {
        throw Object.assign(
          new Error('Request timed out — check your connection and try again', { cause: err }),
          { networkError: 'timeout', transient: true },
        )
      }
      // fetch rejects with a TypeError when no answer came back at all.
      if (err instanceof TypeError) {
        err.networkError = 'network'
        err.transient = true
      }
      throw err
    } finally {
      clearTimeout(timeoutId)
    }
  }
}

//
// Every call here goes straight to Google's REST APIs with fetch — no
// gapi client library needed, which keeps the bundle small. A single
// retry covers the case where our cached token looks unexpired but the
// server disagrees (e.g. access was revoked in another tab). A hard
// timeout means a stalled mobile connection fails loudly instead of
// leaving the UI stuck on "Saving…" forever.
//
// Google throttling the request (a 429, or Drive's rate-limit 403), or
// hiccuping, is waited out and tried again a few times (retry.js) — only
// where trying again can't do the thing twice.
//
async function apiRequest(url, options = {}, retry = true) {
  const { timeoutMs = REQUEST_TIMEOUT_MS, ...fetchOptions } = options
  const res = await fetchWithRetry(attempt(url, fetchOptions, timeoutMs), {
    method: fetchOptions.method,
  })

  if (res.status === 401 && retry) {
    await getAccessToken(true)
    return apiRequest(url, options, false)
  }
  if (!res.ok) {
    const message = await extractErrorMessage(res)
    const err = new Error(`Google API error (${res.status}): ${message.slice(0, 300)}`)
    err.status = res.status
    // Still failing after the tries above: whether it's the kind that passes by
    // itself (the queue keeps trying) or one that needs a person.
    err.transient =
      classifyFailure({
        status: res.status,
        reasons: res.status === 403 && /rate limit/i.test(message) ? ['rateLimitExceeded'] : [],
      }) !== null
    throw err
  }
  return res
}

async function apiFetch(url, options = {}) {
  const res = await apiRequest(url, options)
  if (res.status === 204) return null
  return res.json()
}

// The signed-in account's display name, email and profile-picture URL,
// for the Configuration screen. Any of them can be empty (accounts
// without a custom photo have no `picture`, for one).
export async function fetchUserProfile() {
  const info = await apiFetch('https://www.googleapis.com/oauth2/v3/userinfo')
  return { name: info.name || '', email: info.email || '', picture: info.picture || '' }
}

// A1-notation column letter for a 1-based column number (1 -> A, 27 -> AA).
// This app never needs more than a dozen columns, but the loop is cheap
// and correct beyond Z regardless.
export function colLetter(n) {
  let s = ''
  let rest = n
  while (rest > 0) {
    const remainder = (rest - 1) % 26
    s = String.fromCharCode(65 + remainder) + s
    rest = Math.floor((rest - 1) / 26)
  }
  return s
}

export async function createDriveFolder(name, parentId) {
  const metadata = {
    name,
    mimeType: FOLDER_MIME_TYPE,
    ...(parentId ? { parents: [parentId] } : {}),
  }
  return apiFetch('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  })
}

export async function createSpreadsheet(title) {
  const data = await apiFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: ALWAYS_TABS().map((tab) => ({ properties: { title: tab.title } })),
    }),
  })
  try {
    await Promise.all(ALWAYS_TABS().map((tab) => writeTabHeaders(data.spreadsheetId, tab)))
  } catch (err) {
    // The caller never gets the id of a Sheet that throws here, so nobody
    // else could remove it — it'd sit in the Drive root with empty tabs.
    await deleteFile(data.spreadsheetId).catch(() => {})
    throw err
  }
  return data
}

// The two tabs every business Sheet has, and the header row each starts with.
// `required` is how many of the leading columns every version of Bizlog has
// had (see sheet-schema.js): a Sheet with just those still gets the newer ones.
// `settled` is how many columns the release before this one wrote: past that,
// anything in the way is the person's own and is made room for.
// The tabs every business has from the start; the lazy ones come later, if used.
const ALWAYS_TABS = () => TABS.filter((tab) => !tab.lazy)

const TABS = [
  { title: 'Expenses', headers: EXPENSE_HEADERS, required: 8, settled: 12 },
  { title: 'Mileage', headers: MILEAGE_HEADERS, required: 9, settled: 12 },
  // Tabs for the parts of Bizlog a business turns on later (see modules.js): made
  // the first time they're read or written, so a business that never uses one
  // never has the tab (see ensureTabReady).
  {
    title: 'Vehicles',
    headers: VEHICLE_HEADERS,
    required: VEHICLE_HEADERS.length,
    settled: VEHICLE_HEADERS.length,
    lazy: true,
  },
  {
    title: 'Home Office',
    headers: HOME_OFFICE_HEADERS,
    required: HOME_OFFICE_HEADERS.length,
    settled: HOME_OFFICE_HEADERS.length,
    lazy: true,
  },
  {
    title: 'Assets',
    headers: ASSET_HEADERS,
    required: ASSET_HEADERS.length,
    settled: ASSET_HEADERS.length,
    lazy: true,
  },
  {
    title: 'Tax Payments',
    headers: TAX_PAYMENT_HEADERS,
    required: TAX_PAYMENT_HEADERS.length,
    settled: TAX_PAYMENT_HEADERS.length,
    lazy: true,
  },
  {
    title: 'Tax Years',
    headers: TAX_YEAR_HEADERS,
    required: TAX_YEAR_HEADERS.length,
    settled: TAX_YEAR_HEADERS.length,
    lazy: true,
  },
  {
    title: 'Income',
    headers: INCOME_HEADERS,
    required: INCOME_HEADERS.length,
    settled: INCOME_HEADERS.length,
    lazy: true,
  },
]

// How long a tab's header row, once found right, is taken to still be right.
// Short enough that a column moved in the Sheet mid-session is noticed on the
// next write; long enough that a sync pass costs one look, not one per entry.
const COLUMNS_CHECK_TTL_MS = 2 * 60 * 1000
const columnsCheckedUntil = new Map()
const columnsChecking = new Map()

//
// Makes sure a tab's columns are where Bizlog expects them before it reads or
// writes by position (see sheet-schema.js). A Sheet from an older Bizlog gets
// the headers it lacks; one whose columns have been moved or removed throws a
// SheetColumnsError and nothing is read or written.
//
export function ensureColumns(spreadsheetId, tabName) {
  const tab = TABS.find((t) => t.title === tabName)
  if (!tab) return Promise.resolve()
  const key = `${spreadsheetId}/${tabName}`
  if ((columnsCheckedUntil.get(key) ?? 0) > Date.now()) return Promise.resolve()
  if (columnsChecking.has(key)) return columnsChecking.get(key)

  const run = (async () => {
    // A tab made on first use is made before its header is read.
    if (tab.lazy) await ensureTabReady(spreadsheetId, tabName)
    const [first = []] = await getValues(spreadsheetId, `${tabName}!1:1`)
    const result = checkHeaders(first, tab.headers, tab.required, tab.settled)
    if (result.status === 'mismatch') throw new SheetColumnsError(tabName, result.problems)
    if (result.status === 'upgrade') {
      // The person's own columns are where the new ones go: open up room first,
      // so theirs move right with their data intact. If this is cut short, the
      // next check finds blank cells there and just writes the headers.
      if (result.insert) {
        const sheetId = (await getTabSheetIds(spreadsheetId))[tabName]
        await apiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requests: [
                {
                  insertDimension: {
                    range: {
                      sheetId,
                      dimension: 'COLUMNS',
                      startIndex: result.from,
                      endIndex: result.from + result.add.length,
                    },
                    inheritFromBefore: false,
                  },
                },
              ],
            }),
          },
        )
      }
      const range = `${tabName}!${colLetter(result.from + 1)}1:${colLetter(result.from + result.add.length)}1`
      await apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [result.add] }),
        },
      )
    }
    columnsCheckedUntil.set(key, Date.now() + COLUMNS_CHECK_TTL_MS)
  })().finally(() => columnsChecking.delete(key))
  columnsChecking.set(key, run)
  return run
}

function writeTabHeaders(spreadsheetId, tab) {
  const range = `${tab.title}!A1:${colLetter(tab.headers.length)}1`
  return apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [tab.headers] }),
    },
  )
}

// Puts back any of the standard tabs a Sheet has lost (someone deleted the
// Mileage tab, say), headers and all. Returns the titles it added. A tab
// that exists is left alone, whatever's in it.
export async function ensureTabs(spreadsheetId, titles = null) {
  const have = Object.keys(await getTabSheetIds(spreadsheetId))
  // Asked for by name, any tab; otherwise just the ones every business has —
  // putting back what was lost doesn't invent tabs for parts never used.
  const missing = TABS.filter(
    (tab) => !have.includes(tab.title) && (titles ? titles.includes(tab.title) : !tab.lazy),
  )
  if (missing.length === 0) return []
  await apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: missing.map((tab) => ({ addSheet: { properties: { title: tab.title } } })),
    }),
  })
  await Promise.all(missing.map((tab) => writeTabHeaders(spreadsheetId, tab)))
  return missing.map((tab) => tab.title)
}

//
// Makes sure a Sheet has one of the tabs made on first use (Vehicles, Income),
// with headers, before it's used: a Sheet made before the tab existed — or by
// a business that hasn't used it yet — gets it the first time it's read or written. Safe to call every time, and when another device is adding
// it at the same moment: a tab that turns up in the meantime is used as it is,
// and one that exists with an empty first row gets its headers.
//
export async function ensureTabReady(spreadsheetId, title) {
  const tab = TABS.find((t) => t.title === title)
  if (!tab) throw new Error(`Unknown tab "${title}"`)
  try {
    await ensureTabs(spreadsheetId, [title])
  } catch (err) {
    const have = Object.keys(await getTabSheetIds(spreadsheetId))
    if (!have.includes(title)) throw err
  }
  const [first = []] = await getValues(spreadsheetId, `${title}!1:1`)
  if (first.every((cell) => String(cell ?? '').trim() === '')) {
    await writeTabHeaders(spreadsheetId, tab)
  }
}

export const ensureVehiclesTab = (spreadsheetId) => ensureTabReady(spreadsheetId, 'Vehicles')

// Whether a Sheet has a tab of this name, without making it.
export async function tabExists(spreadsheetId, title) {
  return title in (await getTabSheetIds(spreadsheetId))
}

//
// Moves a freshly-created file into a target folder. Reads its current
// parents first rather than assuming "root" — a spreadsheet created via
// the Sheets API (as opposed to Drive) doesn't always land exactly there.
//
export async function moveFileIntoFolder(fileId, folderId) {
  const current = await apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=parents`,
  )
  const previousParents = (current.parents || []).join(',')
  const params = new URLSearchParams({ addParents: folderId, fields: 'id,parents' })
  if (previousParents) params.set('removeParents', previousParents)
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?${params}`, {
    method: 'PATCH',
  })
}

export async function appendRow(spreadsheetId, tabName, row) {
  await ensureColumns(spreadsheetId, tabName)
  // The range here isn't "write to A1" — for the :append endpoint
  // specifically, a range only tells Sheets which columns to consider;
  // it finds the actual end of existing data in those columns itself
  // and appends after it. `A1` and `A:Z` behave identically here.
  const range = encodeURIComponent(`${tabName}!A1`)
  return apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append` +
      '?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [row] }),
    },
  )
}

//
// Reads a range with an explicit render option. UNFORMATTED_VALUE is used
// for most reads (a plain number or forced-text string comes back exactly
// as written); FORMULA is used specifically to recover a HYPERLINK
// formula's URL, which any other render option would otherwise collapse
// down to just its calculated display text.
//
export async function getValues(
  spreadsheetId,
  range,
  valueRenderOption = 'UNFORMATTED_VALUE',
  { timeoutMs } = {},
) {
  const params = new URLSearchParams({ valueRenderOption })
  const data = await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?${params}`,
    timeoutMs ? { timeoutMs } : {},
  )
  return data.values || []
}

// A whole tab's data rows are one response, and a big history makes that a
// big one — allow it longer than a single-cell read.
const TAB_READ_TIMEOUT_MS = 90000

//
// Every data row (skipping the header) of one tab, as plain values — one
// request. The Ledger lists from this; what only the formula pass can give
// (a receipt's link) is read for one row at a time, when it's wanted (see
// fetchRow).
//
export async function fetchTabValues(spreadsheetId, tabName, columnCount) {
  await ensureColumns(spreadsheetId, tabName)
  const range = `${tabName}!A2:${colLetter(columnCount)}`
  return getValues(spreadsheetId, range, 'UNFORMATTED_VALUE', { timeoutMs: TAB_READ_TIMEOUT_MS })
}

// One row, in both render modes at once — `main` for the values, `formulas`
// for the hyperlink column's URL. Both are [] for a row that has nothing in it.
export async function fetchRow(spreadsheetId, tabName, rowNumber, columnCount) {
  await ensureColumns(spreadsheetId, tabName)
  const range = `${tabName}!A${rowNumber}:${colLetter(columnCount)}${rowNumber}`
  const [main, formulas] = await Promise.all([
    getValues(spreadsheetId, range, 'UNFORMATTED_VALUE'),
    getValues(spreadsheetId, range, 'FORMULA'),
  ])
  return { main: main[0] ?? [], formulas: formulas[0] ?? [] }
}

// One column's cells from the first data row down, blanks kept as '' so the
// array's index is the row's position (index 0 is row 2). Reading just the
// Entry ID column is how a row is found again after it moved.
export async function fetchColumn(
  spreadsheetId,
  tabName,
  columnIndex,
  valueRenderOption = 'UNFORMATTED_VALUE',
) {
  await ensureColumns(spreadsheetId, tabName)
  const letter = colLetter(columnIndex + 1)
  const rows = await getValues(
    spreadsheetId,
    `${tabName}!${letter}2:${letter}`,
    valueRenderOption,
    {
      timeoutMs: TAB_READ_TIMEOUT_MS,
    },
  )
  return rows.map((r) => (r[0] === undefined ? '' : r[0]))
}

export async function updateTabRow(spreadsheetId, tabName, rowNumber, values) {
  await ensureColumns(spreadsheetId, tabName)
  const range = `${tabName}!A${rowNumber}:${colLetter(values.length)}${rowNumber}`
  return apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [values] }),
    },
  )
}

// Every tab's internal numeric grid id, by title. A tab needs it for
// structural operations (like deleting a row) and for a link that opens
// the Sheet on that tab — it's distinct from, and not derivable from, the
// spreadsheet's own id or the tab's title.
export async function getTabSheetIds(spreadsheetId) {
  const data = await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
  )
  return Object.fromEntries(
    (data.sheets || []).map((s) => [s.properties.title, s.properties.sheetId]),
  )
}

export async function getTabSheetId(spreadsheetId, tabName) {
  const ids = await getTabSheetIds(spreadsheetId)
  if (!(tabName in ids)) throw new Error(`Couldn't find a "${tabName}" tab in this spreadsheet`)
  return ids[tabName]
}

export async function deleteTabRow(spreadsheetId, tabName, rowNumber) {
  const sheetId = await getTabSheetId(spreadsheetId, tabName)
  return apiFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: { sheetId, dimension: 'ROWS', startIndex: rowNumber - 1, endIndex: rowNumber },
          },
        },
      ],
    }),
  })
}

//
// Uploads a photo/screenshot as evidence. Drive's multipart upload wants a
// single request body with a JSON metadata part and a binary part,
// separated by a boundary string — this builds that by hand rather than
// pulling in a form-data library. filename is the caller's choice (see
// entry-format.js's buildEvidenceFilename) rather than the file's
// original name, so what lands in Drive is legible and self-linking
// instead of whatever the phone's camera happened to call the photo.
//
export async function uploadEvidence(folderId, file, filename) {
  const boundary = `bizlog-${makeId()}`
  const metadata = { name: filename || file.name || `receipt-${Date.now()}`, parents: [folderId] }
  const fileBuffer = await file.arrayBuffer()

  const preamble =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`
  const epilogue = `\r\n--${boundary}--`

  const body = new Blob([preamble, fileBuffer, epilogue])

  return apiFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
      timeoutMs: uploadTimeoutMs(file.size),
    },
  )
}

// The flat 30s timeout suits a Sheets call, not a 20MB PDF over a phone
// connection — give uploads another 10s per megabyte on top of it.
function uploadTimeoutMs(bytes) {
  return REQUEST_TIMEOUT_MS + Math.ceil(bytes / (1024 * 1024)) * 10000
}

//
// Downloads a file the user picked from Drive (see drive-picker.js) as a
// Blob. Google's own formats (Docs, Sheets, Slides) have no bytes to
// download, so those are exported as PDF instead — which is also the
// form an accountant wants a receipt in.
//
export async function downloadDriveFile(fileId, { exportAsPdf = false } = {}) {
  const url = exportAsPdf
    ? `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=application%2Fpdf`
    : `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`
  const res = await apiRequest(url, { timeoutMs: 120000 })
  return res.blob()
}

// What a Drive folder holds, as { id, name, mimeType, size } — used to
// number files added to an entry's evidence folder and to open them.
export async function listFolderFiles(folderId) {
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'files(id,name,mimeType,size)',
    pageSize: '1000',
  })
  const data = await apiFetch(`https://www.googleapis.com/drive/v3/files?${params}`)
  return data.files || []
}

// Everything directly inside a folder, however many — Drive hands back a
// thousand at a time. Used where a folder can be big (a year of receipts).
export async function listFolderFilesAll(folderId) {
  const files = []
  let pageToken
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,size)',
      pageSize: '1000',
    })
    if (pageToken) params.set('pageToken', pageToken)
    const data = await apiFetch(`https://www.googleapis.com/drive/v3/files?${params}`)
    files.push(...(data.files || []))
    pageToken = data.nextPageToken
  } while (pageToken)
  return files
}

export async function countFolderFiles(folderId) {
  return (await listFolderFiles(folderId)).length
}

export function getDriveFileInfo(fileId) {
  return apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,size`,
  )
}

// One Drive item with what's needed to tell where it lives and whether it's
// already been trashed.
export function getDriveItem(fileId) {
  return apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,parents,trashed`,
  )
}

export async function deleteFile(fileId) {
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE' })
}

//
// The one "Bizlog" folder every business folder lives in, so the app adds a
// single item to the top of someone's Drive rather than one per business.
// Found by name, created if there isn't one. Under drive.file the search
// only ever sees folders this app made (or was handed through the Picker),
// so it can't mistake a person's own "Bizlog" folder for ours — and it
// doesn't care where in Drive the folder has since been moved. If there
// are several (two devices set up at once), the oldest wins.
//
export async function ensureHomeFolder() {
  const params = new URLSearchParams({
    q: `name = '${HOME_FOLDER_NAME}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`,
    orderBy: 'createdTime',
    fields: 'files(id)',
    pageSize: '1',
  })
  const data = await apiFetch(`https://www.googleapis.com/drive/v3/files?${params}`)
  return data.files?.[0] || createDriveFolder(HOME_FOLDER_NAME)
}

//
// The Bizlog home folder if there is one — unlike ensureHomeFolder, never
// makes it. For looking, not for writing.
//
export async function findHomeFolder() {
  const params = new URLSearchParams({
    q: `name = '${HOME_FOLDER_NAME}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`,
    orderBy: 'createdTime',
    fields: 'files(id)',
    pageSize: '1',
  })
  const data = await apiFetch(`https://www.googleapis.com/drive/v3/files?${params}`)
  return data.files?.[0] || null
}

//
// Small JSON files this app keeps in Drive (the shared list of businesses).
// Found by name inside a folder, oldest first — if two devices made one at
// once there are two, and the oldest is the one everybody settles on.
//
export async function findFilesByName(folderId, name) {
  const params = new URLSearchParams({
    q: `name = '${name.replace(/'/g, "\\'")}' and '${folderId}' in parents and trashed = false`,
    orderBy: 'createdTime',
    fields: 'files(id,createdTime,modifiedTime)',
    pageSize: '20',
  })
  const data = await apiFetch(`https://www.googleapis.com/drive/v3/files?${params}`)
  return data.files || []
}

export async function readJsonFile(fileId) {
  const res = await apiRequest(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`)
  return res.json()
}

export function createJsonFile(folderId, name, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
  return uploadEvidence(folderId, blob, name)
}

export function updateJsonFile(fileId, value) {
  return apiFetch(
    `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value, null, 2),
    },
  )
}

//
// Who a Drive file or folder is shared with. `emailMessage` goes in the
// invitation Google sends. Only people are added here (never "anyone with the
// link"); the roles used are reader and commenter.
//
export async function listPermissions(fileId) {
  const params = new URLSearchParams({
    fields: 'permissions(id,type,role,emailAddress,displayName)',
    pageSize: '100',
    supportsAllDrives: 'true',
  })
  const data = await apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?${params}`,
  )
  return data.permissions || []
}

export function createPermission(fileId, { email, role, message }) {
  const params = new URLSearchParams({
    sendNotificationEmail: 'true',
    supportsAllDrives: 'true',
    fields: 'id,type,role,emailAddress',
  })
  if (message) params.set('emailMessage', message)
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?${params}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'user', role, emailAddress: email }),
  })
}

export function deletePermission(fileId, permissionId) {
  return apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${permissionId}?supportsAllDrives=true`,
    { method: 'DELETE' },
  )
}

//
// One-tap setup for a new business: a Drive folder (inside the Bizlog
// home folder), "Expenses" and "Trips" subfolders inside it (evidence for
// expenses and for mileage trips respectively), and a spreadsheet (moved
// into that folder) with Expenses/Mileage tabs already headered. Returns
// everything a Business record needs.
//
// If any step after the business folder succeeds, the whole thing is
// rolled back by deleting that folder (which recursively removes
// whatever was created inside it) rather than leaving a half-set-up,
// unlinked folder sitting in the user's Drive with no record of it and
// no obvious way to find or remove it. The home folder is left: it's
// shared, and the next attempt reuses it.
//
// onStep, if given, is called with a plain-language description of each stage
// as it begins, so the UI can show something other than a frozen button
// through what is several round trips to Google.
//
export async function provisionBusiness(name, onStep = () => {}) {
  onStep('Finding your Bizlog folder…')
  const home = await ensureHomeFolder()
  onStep('Creating the business folder…')
  const folder = await createDriveFolder(folderNameFor(name), home.id)
  // The two subfolders and the Sheet don't depend on one another, so they
  // go out together. Nothing is rolled back until all three have settled:
  // if one fails the others are still in flight, and a Sheet that lands
  // after the cleanup would sit orphaned in the Drive root.
  onStep('Creating the folders and the Sheet…')
  const [expenses, trips, sheet] = await Promise.allSettled([
    createDriveFolder(EXPENSES_FOLDER_NAME, folder.id),
    createDriveFolder(TRIPS_FOLDER_NAME, folder.id),
    createSpreadsheet(sheetTitleFor(name)),
  ])
  try {
    for (const r of [expenses, trips, sheet]) if (r.status === 'rejected') throw r.reason
    onStep('Moving the Sheet into the folder…')
    await moveFileIntoFolder(sheet.value.spreadsheetId, folder.id)
    return {
      driveFolderId: folder.id,
      expensesFolderId: expenses.value.id,
      tripsFolderId: trips.value.id,
      spreadsheetId: sheet.value.spreadsheetId,
    }
  } catch (err) {
    // Best-effort — if even the cleanup fails (e.g. the network drop
    // that caused the original failure hasn't recovered yet), the
    // original error is still what the user needs to see, not this.
    // The Sheet is only inside the folder once it's been moved, so if it
    // exists it has to be removed by itself as well.
    await Promise.all([
      deleteFile(folder.id).catch(() => {}),
      sheet.status === 'fulfilled' && deleteFile(sheet.value.spreadsheetId).catch(() => {}),
    ])
    throw err
  }
}

//
// Sanity-checks a manually-pasted spreadsheet ID before it's saved as a
// business, so a typo surfaces immediately instead of on the next sync.
//
export async function verifySpreadsheet(spreadsheetId) {
  try {
    const data = await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,properties.title`,
    )
    return data.properties?.title || spreadsheetId
  } catch (err) {
    throw new Error(
      "Couldn't find that spreadsheet — check the ID and that you have access to it",
      { cause: err },
    )
  }
}

//
// Same idea for a Drive folder ID — also confirms it's actually a folder,
// not a file someone pasted the wrong ID for.
//
export async function verifyFolder(fileId) {
  let data
  try {
    data = await apiFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType`,
    )
  } catch (err) {
    throw new Error("Couldn't find that folder — check the ID and that you have access to it", {
      cause: err,
    })
  }
  if (data.mimeType !== FOLDER_MIME_TYPE) {
    throw new Error(`"${data.name}" is a file, not a folder`)
  }
  return data.name
}

//
// Looks at one Drive file or folder — works for a Sheet too, which is a
// Drive file — and says what state it's in: 'ok', 'trashed' (still
// reachable, which is why a trashed folder keeps syncing silently),
// 'missing' (Google answers 404: deleted for good, or not this account's),
// or 'unknown' when the question itself couldn't be answered. Anything
// other than a clear 404 is 'unknown' — a dropped connection must never be
// reported as "your files are gone".
//
export async function checkFile(fileId) {
  try {
    const data = await apiFetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,trashed,explicitlyTrashed`,
    )
    return {
      state: data.trashed ? 'trashed' : 'ok',
      name: data.name,
      mimeType: data.mimeType,
      trashed: Boolean(data.trashed),
      explicitlyTrashed: Boolean(data.explicitlyTrashed),
    }
  } catch (err) {
    return { state: err.status === 404 ? 'missing' : 'unknown', error: err.message }
  }
}

// Moves a file or folder to the Drive trash — not a permanent delete: Drive
// keeps it for 30 days and it can be restored until then. A folder takes its
// contents with it. A 404 means it's already gone, which is what was wanted.
export async function trashFile(fileId) {
  try {
    await apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    })
  } catch (err) {
    if (err.status !== 404) throw err
  }
}

//
// Trashes everything a business keeps in Drive: the Sheet, the business
// folder, and its Expenses and Trips folders. Normally the last three are
// inside the first, but a business added by hand can point anywhere, so each
// is trashed in its own right (once, if two fields share an ID). Every one
// is attempted even if another fails, and the failures are reported
// together — trashing is safe to repeat, so the person can simply try again.
//
export async function trashBusinessFiles(business) {
  const ids = [
    ...new Set(
      [
        business.spreadsheetId,
        business.driveFolderId,
        business.expensesFolderId,
        business.tripsFolderId,
      ].filter(Boolean),
    ),
  ]
  const results = await Promise.allSettled(ids.map(trashFile))
  const failed = results.filter((r) => r.status === 'rejected')
  if (failed.length > 0) {
    throw new Error(
      `${failed.length} of ${ids.length} Drive items couldn't be moved to the trash. ${failed[0].reason.message}`,
      { cause: failed[0].reason },
    )
  }
}

// Gives a Drive file or folder — a Sheet is one — a new name. The same call
// sets a Sheet's title, so nothing needs asking of the Sheets API. Setting a
// name is the same when done twice, so it's safe to repeat.
export function renameFile(fileId, name) {
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

// Takes a file or folder back out of the Drive trash. A folder's contents
// come back with it.
export function untrashFile(fileId) {
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: false }),
  })
}
