import { createSignal } from 'solid-js'
import { get, set, del, entries, createStore } from 'idb-keyval'

//
// A copy of each entry — its details and its receipt files — kept on this
// device after it has reached Google, so that losing the Drive files
// (deleted, trash emptied) doesn't mean losing the receipts: a rebuilt
// business can be given them all back (see resend.js, outbox.js).
//
// Kept apart from the outbox on purpose. The outbox drops an entry's files
// once they're in Drive and prunes its synced history to the last few dozen;
// a backup is meant to outlast both, until the person deletes it. Its own
// IndexedDB database, so existing phones need no migration.
//
// On by default, because the cost of not having it is an unrecoverable
// receipt and the cost of having it is storage — which is shown, and can be
// freed (deleteReceiptCopies) or switched off (setBackupsEnabled) in
// Configuration. A record is { id, businessId, type, fields, createdAt,
// attachments, files, hadFiles, bytes, savedAt }; `files` is empty (and
// `hadFiles` true) once its receipt copies have been deleted — the small
// record of the entry stays, so a rebuild can still bring its row back.
//
const store = createStore('bizlog-backups', 'entries')
const SETTING_KEY = 'bizlog.keepReceiptCopies'

function readEnabled() {
  try {
    return localStorage.getItem(SETTING_KEY) !== 'off'
  } catch {
    return true
  }
}

const [enabled, setEnabled] = createSignal(readEnabled())
export const backupsEnabled = enabled

export function setBackupsEnabled(on) {
  setEnabled(on)
  try {
    if (on) localStorage.removeItem(SETTING_KEY)
    else localStorage.setItem(SETTING_KEY, 'off')
  } catch {
    // Not remembered past this session; it falls back to on, the safe side.
  }
}

// Bumped after every change, so the stats in Configuration can re-read.
const [backupsTick, setBackupsTick] = createSignal(0)
export { backupsTick }
const changed = () => setBackupsTick((t) => t + 1)

const bytesOf = (files) => files.reduce((sum, f) => sum + (f.size || 0), 0)

// Keeps a copy of an entry that has just reached Google. `item` is its
// outbox record and `files` what it uploaded. Never throws: the entry is
// already safe in the Sheet, and a full disk must not make it look failed.
export async function saveBackup(item, files) {
  try {
    await set(
      item.id,
      {
        id: item.id,
        businessId: item.businessId,
        type: item.type,
        fields: item.fields,
        createdAt: item.createdAt,
        attachments: item.attachments ?? [],
        files,
        hadFiles: files.length > 0 || Boolean(item.attachments?.length),
        bytes: bytesOf(files),
        savedAt: new Date().toISOString(),
      },
      store,
    )
    changed()
    return true
  } catch {
    return false
  }
}

export function getBackup(id) {
  return get(id, store)
}

export async function listBackups(businessId = null) {
  const all = (await entries(store)).map(([, value]) => value)
  return businessId ? all.filter((b) => b.businessId === businessId) : all
}

// Keeps a backup in step with an edit to the entry it copies: new details,
// and any files attached in the edit. A no-op if there's no backup.
export async function updateBackup(id, { fields, addFiles = [] }) {
  const current = await get(id, store)
  if (!current) return
  const files = [...current.files, ...addFiles]
  await set(
    id,
    {
      ...current,
      ...(fields ? { fields } : {}),
      files,
      hadFiles: current.hadFiles || files.length > 0,
      bytes: bytesOf(files),
    },
    store,
  )
  changed()
}

export async function deleteBackup(id) {
  await del(id, store)
  changed()
}

// Everything kept for one business (it was removed, or started over) — or
// for all of them.
export async function deleteBackups(businessId = null) {
  const doomed = await listBackups(businessId)
  await Promise.all(doomed.map((b) => del(b.id, store)))
  changed()
  return doomed.length
}

//
// Frees the space: drops the receipt files, keeps the record of each entry.
// The receipts themselves stay in Google Drive; what's given up is the
// ability to put them back if Drive ever loses them. Returns how many bytes
// that freed.
//
export async function deleteReceiptCopies() {
  const withFiles = (await listBackups()).filter((b) => b.files.length > 0)
  const freed = withFiles.reduce((sum, b) => sum + b.bytes, 0)
  await Promise.all(
    withFiles.map((b) => set(b.id, { ...b, files: [], hadFiles: true, bytes: 0 }, store)),
  )
  changed()
  return freed
}

// { entries, withFiles, files, bytes } over one business or all.
export async function backupStats(businessId = null) {
  const all = await listBackups(businessId)
  const withFiles = all.filter((b) => b.files.length > 0)
  return {
    entries: all.length,
    withFiles: withFiles.length,
    files: withFiles.reduce((sum, b) => sum + b.files.length, 0),
    bytes: withFiles.reduce((sum, b) => sum + b.bytes, 0),
  }
}
