//
// Business config lives in localStorage on this device. It's small
// (a handful of businesses, each just a name + a few Drive/Sheets IDs) and
// there's nothing sensitive in it — the actual data lives in your own
// Google Drive. Export/import exists so you can carry it to a second
// phone or laptop without retyping IDs.
//
// It is also the only record of which Drive files belong to which
// business, so it's treated as precious: a value that can't be read is set
// aside rather than overwritten by the next save, and a save that fails is
// reported rather than swallowed.
//
const BUSINESSES_KEY = 'bizlog.businesses'
const CORRUPT_KEY = 'bizlog.businesses.unreadable'
const ACTIVE_ID_KEY = 'bizlog.activeBusinessId'

const isText = (value) => typeof value === 'string' && value.trim().length > 0

// The fields without which a business can't be used at all. The two
// evidence folders are checked when a business is created or imported, but
// not here, so a record from before they existed still loads.
export function isBusiness(value) {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    isText(value.id) &&
    isText(value.name) &&
    isText(value.spreadsheetId) &&
    isText(value.driveFolderId)
  )
}

// Keeps what was there before it's lost: the next save would otherwise
// replace an unreadable value with a list that has nothing in it, and the
// Drive IDs inside could never be recovered.
function setAside(raw) {
  try {
    localStorage.setItem(CORRUPT_KEY, raw)
  } catch {
    // Nowhere to put it either; nothing more can be done.
  }
}

// Returns the saved businesses (each a { id, name, emoji, spreadsheetId,
// driveFolderId, expensesFolderId, tripsFolderId, createdAt }), or [] if none yet.
// Anything that can't be used is left out and the original kept under
// CORRUPT_KEY.
export function loadBusinesses() {
  let raw
  try {
    raw = localStorage.getItem(BUSINESSES_KEY)
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('not a list')
    const usable = parsed.filter(isBusiness)
    if (usable.length !== parsed.length) setAside(raw)
    return usable
  } catch {
    setAside(raw)
    return []
  }
}

// Throws if the list can't be stored (storage full, or blocked) — callers
// must not show a change as made when it hasn't been.
export function saveBusinesses(businesses) {
  try {
    localStorage.setItem(BUSINESSES_KEY, JSON.stringify(businesses))
  } catch (err) {
    throw new Error(`Couldn't save to this device's storage (${err.message || err})`, {
      cause: err,
    })
  }
}

export function loadActiveBusinessId() {
  try {
    return localStorage.getItem(ACTIVE_ID_KEY) || null
  } catch {
    return null
  }
}

// Only a convenience (which business to open on): when it can't be saved the
// app simply opens on the first one next time.
export function saveActiveBusinessId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_ID_KEY, id)
    else localStorage.removeItem(ACTIVE_ID_KEY)
  } catch {
    // See above.
  }
}

export function exportConfigBlob() {
  const payload = {
    exportedAt: new Date().toISOString(),
    businesses: loadBusinesses(),
  }
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
}

const ID_FIELDS = [
  ['spreadsheetId', 'Sheet ID'],
  ['driveFolderId', 'folder ID'],
  ['expensesFolderId', 'Expenses folder ID'],
  ['tripsFolderId', 'Trips folder ID'],
]

//
// Reads a config file someone chose to import, and refuses anything that
// would leave the app with a business it can't use: it's far better to say
// which one is wrong than to load it and fail later, at sync time, with a
// Google error. A file with no businesses is refused too — importing
// replaces the whole list, so an empty one would silently wipe it.
//
export function parseConfigImport(text) {
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error('That file isn’t a Bizlog config export (it isn’t valid JSON)')
  }
  if (!payload || !Array.isArray(payload.businesses)) {
    throw new Error('Not a Bizlog config export')
  }
  if (payload.businesses.length === 0) {
    throw new Error(
      'That export has no businesses in it, so importing it would only empty the list',
    )
  }
  const seen = new Set()
  payload.businesses.forEach((b, i) => {
    const label = isText(b?.name) ? `“${b.name}”` : `Business ${i + 1}`
    if (!b || typeof b !== 'object' || !isText(b.id) || !isText(b.name)) {
      throw new Error(`${label} in that file is missing its name or ID`)
    }
    for (const [field, noun] of ID_FIELDS) {
      if (!isText(b[field])) throw new Error(`${label} in that file is missing its ${noun}`)
    }
    if (seen.has(b.id)) throw new Error(`${label} appears twice in that file`)
    seen.add(b.id)
  })
  return payload.businesses
}
