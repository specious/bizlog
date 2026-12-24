import { folderOf, labelOf, titleOf } from './entry-types.js'
import { downloadDriveFile, getDriveFileInfo, listFolderFilesAll } from './google-api.js'
import { driveRefFromUrl } from './attachments.js'
import { evidenceKey, fetchEvidenceLinks } from './ledger.js'
import { toCents, tripCents } from './money.js'
import { ZipWriter, MAX_ZIP_FILES } from './zip.js'
import { safeFilename } from './download.js'

//
// A year's receipts as ZIP files, named the way they are in Drive (date,
// vendor, Entry ID), with an index.csv saying which receipt belongs to which
// entry — for handing to an accountant, or for keeping offline.
//
// The files can add up (a year of phone photos is hundreds of megabytes) and a
// browser has to hold an archive in memory while it is built, so one archive is
// kept to PART_BYTES and a bigger year becomes several. An entry's files are
// never split between two. Planning (what exists, how big) is one step and
// building a part another, so the person sees the size before any of it is
// downloaded, and each part is its own tap — phones only allow a download from
// a tap.
//

export const PART_BYTES = 250 * 1024 * 1024
const FOLDER = 'application/vnd.google-apps.folder'
const FETCH_AT_ONCE = 4

// Runs `fn` over `items`, a few at a time, in order of the results.
async function mapPool(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await fn(items[i], i)
      }
    }),
  )
  return results
}

const aborted = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' })
const check = (signal) => {
  if (signal?.aborted) throw aborted()
}

// Groups of files with a size each, into parts no bigger than `maxBytes` (a
// single group bigger than that gets a part to itself), also never more than
// MAX_ZIP_FILES files. Returns arrays of group indexes, in order.
export function splitIntoParts(groups, maxBytes = PART_BYTES) {
  const parts = []
  let current = []
  let bytes = 0
  let files = 0
  groups.forEach((group, i) => {
    const size = group.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0)
    const over = bytes + size > maxBytes || files + group.files.length > MAX_ZIP_FILES - 2
    if (current.length > 0 && over) {
      parts.push(current)
      current = []
      bytes = 0
      files = 0
    }
    current.push(i)
    bytes += size
    files += group.files.length
  })
  if (current.length > 0) parts.push(current)
  return parts
}

// A cell that opens in a spreadsheet as the text it is: one that starts with =,
// +, - or @ would be run as a formula, and a vendor name is someone else's text.
const cell = (value) => {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
export const toCsv = (rows) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

function indexRow(entry, files, status) {
  const f = entry.fields
  const isTrip = entry.type === 'mileage'
  return [
    entry.id ?? '',
    f.date,
    INDEX_TYPE_NAME[entry.type] ?? labelOf(entry.type),
    titleOf(entry, 'to'),
    isTrip ? '' : (f.category ?? ''),
    // Left empty, not 0.00, while the amount (or miles) hasn't been filled in.
    Number(isTrip ? f.miles : f.amount)
      ? ((isTrip ? tripCents(f) : toCents(f.amount)) / 100).toFixed(2)
      : '',
    files.map((x) => x.name).join('; '),
    status,
  ]
}
// What the index calls each kind of entry (kept as it always was).
const INDEX_TYPE_NAME = { expense: 'Expense', mileage: 'Mileage' }

const INDEX_HEADER = [
  'Entry ID',
  'Date',
  'Type',
  'Vendor / route',
  'Category',
  'Amount',
  'Files',
  'Status',
]

//
// What a year's receipts are and how big: for each entry of `entries` (the
// ones dated in the year, from the Ledger) that has a file linked, the
// file or files behind the link. Nothing is downloaded. Returns
//   { groups, missing, parts, totalFiles, totalBytes }
// where a group is { entry, root: 'Expenses' | 'Trips', folderName, files },
// `missing` lists entries whose link couldn't be followed (with why), and
// `parts` is splitIntoParts over the groups.
//
export async function planReceiptBundle(business, entries, { signal, onStatus } = {}) {
  const withFiles = entries.filter((e) => e.hasEvidence)
  const groups = []
  const missing = []
  if (withFiles.length === 0) return { groups, missing, parts: [], totalFiles: 0, totalBytes: 0 }

  onStatus?.('Reading the links in your Sheet…')
  const links = await fetchEvidenceLinks(business)
  check(signal)

  // Each entry's file or folder sits directly in the business's Expenses or
  // Trips folder, so listing those two answers for nearly all of them at once.
  onStatus?.('Looking in your Drive folders…')
  const known = new Map()
  for (const [type, folderId] of [
    ['expense', business.expensesFolderId],
    ['mileage', business.tripsFolderId],
  ]) {
    if (!folderId || !withFiles.some((e) => e.type === type)) continue
    for (const item of await listFolderFilesAll(folderId)) known.set(item.id, item)
    check(signal)
  }

  const resolved = await mapPool(withFiles, FETCH_AT_ONCE, async (entry) => {
    check(signal)
    const url = links.get(evidenceKey(entry.type, entry.id, entry.rowNumber))
    if (!url) return { entry, problem: 'its link couldn’t be read from the Sheet' }
    const ref = driveRefFromUrl(url)
    if (!ref) return { entry, problem: 'its link isn’t a Drive file or folder' }
    let item = known.get(ref.id)
    try {
      item ??= await getDriveFileInfo(ref.id)
      const isFolder = item.mimeType === FOLDER
      const files = isFolder
        ? (await listFolderFilesAll(ref.id))
            .filter((f) => f.mimeType !== FOLDER)
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        : [item]
      return {
        entry,
        root: folderOf(entry.type),
        folderName: isFolder ? item.name : null,
        files,
      }
    } catch (err) {
      return {
        entry,
        problem: err.status === 404 ? 'its file is gone, or this app can’t open it' : err.message,
      }
    }
  })
  for (const r of resolved) {
    if (r.problem) missing.push({ entry: r.entry, reason: r.problem })
    else if (r.files.length === 0) missing.push({ entry: r.entry, reason: 'its folder is empty' })
    else groups.push(r)
  }

  const parts = splitIntoParts(groups)
  return {
    groups,
    missing,
    parts,
    totalFiles: groups.reduce((n, g) => n + g.files.length, 0),
    totalBytes: groups.reduce(
      (n, g) => n + g.files.reduce((s, f) => s + (Number(f.size) || 0), 0),
      0,
    ),
  }
}

async function downloadChecked(file, signal) {
  let lastError
  for (let attempt = 0; attempt < 2; attempt++) {
    check(signal)
    try {
      const blob = await downloadDriveFile(file.id)
      // A download that comes back short is a damaged receipt: worse than none,
      // because it looks like one.
      if (file.size && blob.size !== Number(file.size)) {
        throw new Error(`it arrived incomplete (${blob.size} of ${file.size} bytes)`)
      }
      return blob
    } catch (err) {
      if (err.name === 'AbortError') throw err
      lastError = err
    }
  }
  throw lastError
}

//
// Downloads one part of a plan and packs it. Files that can't be fetched are
// left out and listed — in MISSING.txt inside the archive and in the returned
// `failed` — rather than stopping the rest or being left out unmentioned.
// `onProgress({ done, total, bytes })` after every file; `signal` cancels.
// Returns { blob, filename, failed }.
//
export async function buildBundlePart(
  business,
  year,
  plan,
  partIndex,
  { signal, onProgress } = {},
) {
  const part = plan.parts[partIndex].map((i) => plan.groups[i])
  const total = part.reduce((n, g) => n + g.files.length, 0)
  const many = plan.parts.length > 1
  const label = many ? ` (part ${partIndex + 1} of ${plan.parts.length})` : ''
  const root = `${safeFilename(business.name)} ${year} receipts${label}`
  const zip = new ZipWriter()
  const failed = []
  const index = [INDEX_HEADER]
  let done = 0
  let bytes = 0

  for (const group of part) {
    const got = []
    for (const file of group.files) {
      check(signal)
      try {
        const blob = await downloadChecked(file, signal)
        const dir = group.folderName ? `${group.root}/${group.folderName}` : group.root
        await zip.add(`${root}/${dir}/${file.name}`, blob)
        got.push(file)
        bytes += blob.size
      } catch (err) {
        if (err.name === 'AbortError') throw err
        failed.push({ entry: group.entry, file, reason: err.message })
      }
      onProgress?.({ done: ++done, total, bytes })
    }
    const lost = group.files.length - got.length
    index.push(
      indexRow(
        group.entry,
        got,
        lost ? `${lost} of ${group.files.length} files not downloaded` : 'ok',
      ),
    )
  }
  // Entries whose files couldn't even be found are part of the first archive's
  // story, so the index and the notes account for every entry that has one.
  const notFound = partIndex === 0 ? plan.missing : []
  for (const m of notFound) index.push(indexRow(m.entry, [], `not downloaded: ${m.reason}`))
  await zip.add(`${root}/index.csv`, toCsv(index))

  const problems = [
    ...notFound.map((m) => `${describe(m.entry)} — ${m.reason}`),
    ...failed.map((f) => `${describe(f.entry)} — ${f.file.name}: ${f.reason}`),
  ]
  if (problems.length > 0) {
    await zip.add(
      `${root}/MISSING.txt`,
      `These receipts are not in this archive. They may still be in Google Drive.\r\n\r\n${problems.join('\r\n')}\r\n`,
    )
  }
  return { blob: zip.finish(), filename: `${root}.zip`, failed }
}

const describe = (e) => `${e.fields.date} ${titleOf(e, 'to')} [${e.id ?? 'no ID'}]`
