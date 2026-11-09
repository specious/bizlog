import { getAccessToken } from './google-auth.js'
import { makeId } from './id.js'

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
]

const REQUEST_TIMEOUT_MS = 30000
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder'

async function extractErrorMessage(res) {
  const bodyText = await res.text().catch(() => '')
  try {
    const parsed = JSON.parse(bodyText)
    return parsed?.error?.message || bodyText
  } catch {
    return bodyText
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
async function apiRequest(url, options = {}, retry = true) {
  const { timeoutMs = REQUEST_TIMEOUT_MS, ...fetchOptions } = options
  const token = await getAccessToken()
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  let res
  try {
    res = await fetch(url, {
      ...fetchOptions,
      headers: { ...(fetchOptions.headers || {}), Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Request timed out — check your connection and try again', { cause: err })
    }
    throw err
  } finally {
    clearTimeout(timeoutId)
  }

  if (res.status === 401 && retry) {
    await getAccessToken(true)
    return apiRequest(url, options, false)
  }
  if (!res.ok) {
    const message = await extractErrorMessage(res)
    throw new Error(`Google API error (${res.status}): ${message.slice(0, 300)}`)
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
      sheets: [{ properties: { title: 'Expenses' } }, { properties: { title: 'Mileage' } }],
    }),
  })
  const expenseRange = `Expenses!A1:${colLetter(EXPENSE_HEADERS.length)}1`
  const mileageRange = `Mileage!A1:${colLetter(MILEAGE_HEADERS.length)}1`
  await Promise.all([
    apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${data.spreadsheetId}/values/${encodeURIComponent(expenseRange)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [EXPENSE_HEADERS] }),
      },
    ),
    apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${data.spreadsheetId}/values/${encodeURIComponent(mileageRange)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [MILEAGE_HEADERS] }),
      },
    ),
  ])
  return data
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
export async function getValues(spreadsheetId, range, valueRenderOption = 'UNFORMATTED_VALUE') {
  const params = new URLSearchParams({ valueRenderOption })
  const data = await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?${params}`,
  )
  return data.values || []
}

//
// Fetches every data row (skipping the header) of one tab, in both
// render modes at once — ledger.js uses `main` for everything except the
// hyperlink column, which it recovers from `formulas`.
//
export async function fetchTabRows(spreadsheetId, tabName, columnCount) {
  const range = `${tabName}!A2:${colLetter(columnCount)}`
  const [main, formulas] = await Promise.all([
    getValues(spreadsheetId, range, 'UNFORMATTED_VALUE'),
    getValues(spreadsheetId, range, 'FORMULA'),
  ])
  return { main, formulas }
}

export async function updateTabRow(spreadsheetId, tabName, rowNumber, values) {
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

export async function countFolderFiles(folderId) {
  return (await listFolderFiles(folderId)).length
}

export function getDriveFileInfo(fileId) {
  return apiFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,size`,
  )
}

export async function deleteFile(fileId) {
  return apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE' })
}

//
// One-tap setup for a new business: a Drive folder, "Receipts" and
// "Trips" subfolders inside it (evidence for expenses and for mileage
// trips respectively), and a spreadsheet (moved into that folder) with
// Expenses/Mileage tabs already headered. Returns everything a Business
// record needs.
//
// If any step after the top-level folder succeeds, the whole thing is
// rolled back by deleting that folder (which recursively removes
// whatever was created inside it) rather than leaving a half-set-up,
// unlinked folder sitting in the user's Drive with no record of it and
// no obvious way to find or remove it.
//
export async function provisionBusiness(name) {
  const folder = await createDriveFolder(`Bizlog — ${name}`)
  try {
    const receipts = await createDriveFolder('Receipts', folder.id)
    const trips = await createDriveFolder('Trips', folder.id)
    const spreadsheet = await createSpreadsheet(`Bizlog — ${name}`)
    await moveFileIntoFolder(spreadsheet.spreadsheetId, folder.id)
    return {
      driveFolderId: folder.id,
      receiptsFolderId: receipts.id,
      tripsFolderId: trips.id,
      spreadsheetId: spreadsheet.spreadsheetId,
    }
  } catch (err) {
    await deleteFile(folder.id).catch(() => {
      // Best-effort — if even the cleanup fails (e.g. the network drop
      // that caused the original failure hasn't recovered yet), the
      // original error is still what the user needs to see, not this.
    })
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
