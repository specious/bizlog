import {
  createJsonFile,
  ensureHomeFolder,
  findFilesByName,
  findHomeFolder,
  readJsonFile,
  updateJsonFile,
} from './google-api.js'
import { isBusiness } from './config.js'

//
// The list of businesses, kept in the person's own Google Drive so that every
// device they sign in on has it — instead of each one needing its list carried
// across by hand (Export/Import config still works, as a file backup).
//
// It's one small JSON file, `bizlog-businesses.json`, inside the Bizlog folder
// every business folder lives in. Under the drive.file permission Bizlog can
// see the files it made, on any device, and nothing else, so it needs no more
// access than it already has.
//
// Devices meet in the middle rather than one overwriting another: each sync
// reads the file, merges it with the device's own list, and writes the result
// back. Merging is by business id, the more recently changed version wins, and
// a business removed on one device leaves a "tombstone" so it isn't brought
// back from another's stale copy. That's all pure and tested (mergeConfigs);
// the Drive part around it is thin.
//
// What it can't do is lock: two devices syncing in the same second could each
// write without having seen the other. The window is a round trip, and the
// next sync of either repairs it — nothing is lost, because every merge is a
// union.
//

export const CONFIG_FILE_NAME = 'bizlog-businesses.json'
export const CONFIG_VERSION = 1
const MAX_TOMBSTONES = 500

// When a business record was last changed, for deciding which copy is newer.
const stamp = (b) => b.updatedAt || b.createdAt || ''

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A document read from Drive, checked. Anything not understood is an error
// rather than "empty": a sync that wrote over a file it couldn't read would
// destroy the list for every device.
export function parseConfigDoc(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.businesses)) {
    throw new Error(
      'The shared business list in your Drive isn’t in a form this version understands',
    )
  }
  if (value.version > CONFIG_VERSION) {
    throw new Error(
      'The shared business list was saved by a newer version of Bizlog — reload to update',
    )
  }
  if (!value.businesses.every(isBusiness)) {
    throw new Error('The shared business list in your Drive has an entry this version can’t read')
  }
  const removed = Array.isArray(value.removed)
    ? value.removed.filter((r) => r && typeof r.id === 'string' && typeof r.removedAt === 'string')
    : []
  return { businesses: value.businesses, removed }
}

//
// Merges this device's list with Drive's. `local` and `remote` are both
// { businesses, removed: [{ id, removedAt }] }. `protectedIds` are businesses
// that stay on this device even though another removed them, because work for
// them is still waiting here (see business-data.js) — dropping the business
// would strand it. Returns:
//   doc       what Drive should hold ({ businesses, removed })
//   list      what this device should hold (doc's businesses, plus the protected)
//   removed   the tombstones, for this device to remember
//   dropped   businesses this device had that are now gone (removed elsewhere)
//   added     businesses this device didn't have
//   changedLocal / changedRemote   whether either side needs writing
//
export function mergeConfigs(local, remote, { protectedIds = new Set() } = {}) {
  const tombs = new Map()
  for (const t of [...remote.removed, ...local.removed]) {
    if (!tombs.has(t.id) || tombs.get(t.id) < t.removedAt) tombs.set(t.id, t.removedAt)
  }

  // Newest version of each business. This device's order is kept (it's the one
  // the person arranged here), with businesses new to it added after; on a tie
  // this device's own copy stands.
  const best = new Map()
  for (const b of [...local.businesses, ...remote.businesses]) {
    const have = best.get(b.id)
    if (!have) best.set(b.id, b)
    else if (stamp(b) > stamp(have)) best.set(b.id, b)
  }

  // A removal only beats a business that was last changed before it — one
  // added back since (re-imported, say) has to survive the old tombstone.
  const removedNow = (b) => tombs.has(b.id) && stamp(b) <= tombs.get(b.id)
  const alive = [...best.values()].filter((b) => !removedNow(b))
  const resurrected = new Set(alive.filter((b) => tombs.has(b.id)).map((b) => b.id))
  for (const id of resurrected) tombs.delete(id)

  const kept = local.businesses.filter((b) => removedNow(b) && protectedIds.has(b.id))
  const list = [...alive, ...kept.filter((b) => !alive.some((a) => a.id === b.id))]

  const removed = [...tombs]
    .map(([id, removedAt]) => ({ id, removedAt }))
    .sort((a, b) => b.removedAt.localeCompare(a.removedAt))
    .slice(0, MAX_TOMBSTONES)
  const doc = { businesses: alive, removed }

  const localIds = new Set(local.businesses.map((b) => b.id))
  return {
    doc,
    list,
    removed,
    dropped: local.businesses.filter((b) => !list.some((x) => x.id === b.id)),
    added: list.filter((b) => !localIds.has(b.id)),
    changedLocal:
      !same(sortById(list), sortById(local.businesses)) ||
      !same(sortTombs(removed), sortTombs(local.removed)),
    changedRemote:
      !same(sortById(alive), sortById(remote.businesses)) ||
      !same(sortTombs(removed), sortTombs(remote.removed)),
  }
}

const sortById = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id))
const sortTombs = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id))

// Several files with the one name (two devices made one at once) read as a
// single union.
function unite(docs) {
  return docs.reduce((all, d) => mergeConfigs(all, d).doc, { businesses: [], removed: [] })
}

//
// One round with Drive: read what's there, merge, and write back if Drive's
// copy is out of date. Returns the merge (see mergeConfigs) and what happened
// to Drive: { merge, wrote: 'created' | 'updated' | null }. The file is only
// created when there's something to put in it, so a new device with nothing
// yet doesn't leave an empty file (or an empty Bizlog folder) behind.
//
export async function syncConfigWithDrive(local, { protectedIds } = {}) {
  const home = await findHomeFolder()
  const files = home ? await findFilesByName(home.id, CONFIG_FILE_NAME) : []
  const remote = unite(
    (await Promise.all(files.map((f) => readJsonFile(f.id)))).map(parseConfigDoc),
  )

  const merge = mergeConfigs(local, remote, { protectedIds })
  const payload = {
    version: CONFIG_VERSION,
    updatedAt: new Date().toISOString(),
    ...merge.doc,
  }
  const nothing = merge.doc.businesses.length === 0 && merge.doc.removed.length === 0

  if (files.length === 0) {
    if (nothing) return { merge, wrote: null }
    const folder = home ?? (await ensureHomeFolder())
    await createJsonFile(folder.id, CONFIG_FILE_NAME, payload)
    return { merge, wrote: 'created' }
  }
  // More than one file also needs writing: the oldest becomes the one.
  if (merge.changedRemote || files.length > 1) {
    await updateJsonFile(files[0].id, payload)
    return { merge, wrote: 'updated' }
  }
  return { merge, wrote: null }
}
