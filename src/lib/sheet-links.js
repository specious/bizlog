import { getTabSheetIds } from './google-api.js'

//
// Links that open a business's Sheet at the right place: the right tab,
// and a specific row. Opening "the Sheet" and then hunting for an entry in
// a few hundred rows is exactly what a link from the app should save.
//
// Google's address for a spot in a spreadsheet is `#gid=<tab id>&range=<cell>`,
// and a tab's id can only be had by asking the API. It never changes for a
// tab, so it's remembered per spreadsheet: later links are built with no
// request, which also matters because a link built *after* an await can't
// be opened from a tap on iOS (the browser no longer considers the tap
// the cause) — here they're always plain <a href>s.
//
const CACHE_KEY = 'bizlog.sheetTabIds'

export function sheetUrl(spreadsheetId, { gid = null, row = null } = {}) {
  const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  if (gid === null) return base
  return `${base}#gid=${gid}${row ? `&range=A${row}` : ''}`
}

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}
  } catch {
    return {}
  }
}

// The remembered id for a tab, or null if it hasn't been looked up yet.
export function cachedTabGid(spreadsheetId, tabName) {
  return readCache()[spreadsheetId]?.[tabName] ?? null
}

// Looks up (and remembers) a tab's id.
export async function tabGid(spreadsheetId, tabName) {
  const cached = cachedTabGid(spreadsheetId, tabName)
  if (cached !== null) return cached
  const ids = await getTabSheetIds(spreadsheetId)
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...readCache(), [spreadsheetId]: ids }))
  } catch {
    // Not remembered; the next link just asks again.
  }
  return ids[tabName] ?? null
}
