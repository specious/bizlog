//
// Business config lives in localStorage on this device. It's small
// (a handful of businesses, each just a name + a few Drive/Sheets IDs) and
// there's nothing sensitive in it — the actual data lives in your own
// Google Drive. Export/import exists so you can carry it to a second
// phone or laptop without retyping IDs.
//
const BUSINESSES_KEY = 'bizlog.businesses'
const ACTIVE_ID_KEY = 'bizlog.activeBusinessId'

// Returns the saved businesses (each a { id, name, emoji, spreadsheetId,
// driveFolderId, receiptsFolderId, tripsFolderId, createdAt }), or [] if none yet.
export function loadBusinesses() {
  try {
    const raw = localStorage.getItem(BUSINESSES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveBusinesses(businesses) {
  localStorage.setItem(BUSINESSES_KEY, JSON.stringify(businesses))
}

export function loadActiveBusinessId() {
  return localStorage.getItem(ACTIVE_ID_KEY) || null
}

export function saveActiveBusinessId(id) {
  if (id) localStorage.setItem(ACTIVE_ID_KEY, id)
  else localStorage.removeItem(ACTIVE_ID_KEY)
}

export function exportConfigBlob() {
  const payload = {
    exportedAt: new Date().toISOString(),
    businesses: loadBusinesses(),
  }
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
}

export function parseConfigImport(text) {
  const payload = JSON.parse(text)
  if (!Array.isArray(payload.businesses)) throw new Error('Not a Bizlog config export')
  return payload.businesses
}
