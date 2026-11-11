//
// crypto.randomUUID is available in every browser we target (all support
// installable PWAs), but we fall back just in case we're ever loaded in a
// non-secure context where it's undefined.
//
export function makeId() {
  if (crypto?.randomUUID) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

//
// An 8-hex-character prefix of the full id — used anywhere the id needs
// to be human-visible (a filename, a spreadsheet cell) rather than just
// an internal key. 32 bits of randomness is well past the collision risk
// that matters at the scale of one business's expense log, and using a
// short, consistent form in both the filename and the sheet row is what
// makes the two obviously the same record at a glance.
//
export const ENTRY_ID_LENGTH = 8

export function shortId(id) {
  return id.slice(0, ENTRY_ID_LENGTH)
}
