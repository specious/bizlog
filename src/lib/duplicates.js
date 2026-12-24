//
// Telling whether an entry about to be saved is one that's already been logged.
// Pure, so it's tested; where the entries to compare with come from is
// known-entries.js.
//
// Two entries are never "the same" on one field: someone buys coffee at the
// same place every morning. What marks a double entry is several things
// agreeing at once, and the strongest of all is the same receipt file attached
// twice. Matches come back with a level:
//
//   'likely'    — same amount and (near-)same vendor on the same day, or the
//                 same attached file.
//   'possible'  — the same amount and vendor a few days apart, with the same
//                 business purpose (the date is often the receipt's, not the
//                 day it was entered) — unless the person buys this regularly,
//                 in which case a near date proves nothing.
//
// A trip is the same idea on route and distance. A round trip is two
// different entries (A → B, then B → A), so a reversed route is not a match.
//
// An entry can be saved before its amount (or a trip before its miles) is
// known. Two blanks are not "the same amount", but the same place on the same
// day with one still blank may well be the entry someone came back to finish —
// and made again instead — so that is 'possible'.
//

const SUFFIXES = new Set(['inc', 'llc', 'ltd', 'co', 'corp', 'corporation', 'company', 'the'])

// A vendor as it would be compared: case, accents, punctuation, legal
// suffixes and store numbers ("#4412", "store 12") taken out.
export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/(#|\bno\.?|\bstore|\bunit)\s*\d+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !SUFFIXES.has(w))
    .join(' ')
}

// Edits to turn one into the other, where swapping two neighbouring letters
// (the commonest typo) is one edit, not two.
function editDistance(a, b) {
  if (a === b) return 0
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

// 0 (nothing alike) to 1 (the same, once normalized). "Home Depot" and "The
// Home Depot #4412" are 1; "Home Depot" and "Home Depot Garden Center" are
// high because one is wholly inside the other; "Staples" and "Staplse" is a
// typo's distance; "Staples" and "Starbucks" is low.
export function similarity(a, b) {
  const x = normalizeText(a)
  const y = normalizeText(b)
  if (!x || !y) return 0
  if (x === y) return 1
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  if (short.length >= 4 && ` ${long} `.includes(` ${short} `)) return 0.9
  const xs = new Set(x.split(' '))
  const ys = new Set(y.split(' '))
  const shared = [...xs].filter((w) => ys.has(w)).length
  const jaccard = shared / (xs.size + ys.size - shared)
  const typo = 1 - editDistance(x, y) / Math.max(x.length, y.length)
  return Math.max(jaccard, typo)
}

const MATCH = 0.85
const SAME_PLACE = 0.6

// Whole days between two ISO dates (YYYY-MM-DD), without time zones in it.
export function daysBetween(a, b) {
  const t = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  if (!a || !b) return Infinity
  return Math.abs(Math.round((t(a) - t(b)) / 86400000))
}

const sameAmount = (a, b) =>
  Number(a) !== 0 && Math.round(Number(a) * 100) === Math.round(Number(b) * 100)
const sameDistance = (a, b) => Number(a) > 0 && Math.abs(Number(a) - Number(b)) <= 0.1
const sameText = (a, b) => {
  const x = normalizeText(a)
  return x !== '' && x === normalizeText(b)
}

// How many days apart still counts as "a date entered differently".
const NEAR_DAYS = 3

//
// What `candidate` ({ type, fields }) duplicates among `known` (each { id,
// type, fields, loggedAt?, hasReceipt? }), nearest first — and only the likely ones if there are any. `fileMatches` is
// the set of known ids that hold a file identical to one being attached (see
// findDuplicateFiles). `excludeId` is the entry being edited, which is of
// course the same as itself.
//
export function findDuplicates(candidate, known, { fileMatches = new Set(), excludeId } = {}) {
  const pool = known.filter((k) => k.type === candidate.type && k.id !== excludeId)
  const isTrip = candidate.type === 'mileage'
  const isExpense = candidate.type === 'expense'

  // Entries that look like this one on the other fields, ignoring the date:
  // a person who buys the same thing all the time — or is paid the same
  // retainer every month — has many. The name to compare is the vendor, or the
  // payer.
  const alike = (a, b) =>
    isTrip
      ? routeMatch(a.fields, b.fields) >= MATCH && sameDistance(a.fields.miles, b.fields.miles)
      : similarity(nameOf(a), nameOf(b)) >= MATCH && sameAmount(a.fields.amount, b.fields.amount)

  const otherDays = new Set(
    pool
      .filter((k) => alike(candidate, k) && k.fields.date !== candidate.fields.date)
      .map((k) => k.fields.date),
  )
  const habitual = otherDays.size >= 3

  const found = []
  for (const k of pool) {
    const days = daysBetween(candidate.fields.date, k.fields.date)
    const sameFile = fileMatches.has(k.id)
    let level = null
    if (sameFile) {
      level = 'likely'
    } else if (alike(candidate, k)) {
      if (days === 0) level = 'likely'
      else if (days <= NEAR_DAYS && !habitual && samePurpose(candidate, k)) level = 'possible'
    } else if (
      days === 0 &&
      (!figureOf(candidate) || !figureOf(k)) &&
      (isTrip
        ? routeMatch(candidate.fields, k.fields) >= MATCH
        : similarity(nameOf(candidate), nameOf(k)) >= MATCH)
    ) {
      level = 'possible'
    } else if (
      // Same amount, same day, and a vendor that's plausibly the same place
      // written differently.
      isExpense &&
      days === 0 &&
      sameAmount(candidate.fields.amount, k.fields.amount) &&
      similarity(candidate.fields.vendor, k.fields.vendor) >= SAME_PLACE
    ) {
      level = 'possible'
    }
    if (level) found.push({ entry: k, level, days, sameFile })
  }
  // When something is almost certainly the same, near misses are only noise.
  const strong = found.filter((f) => f.level === 'likely')
  const shown = strong.length > 0 ? strong : found
  return shown.sort(
    (a, b) => a.days - b.days || String(b.entry.loggedAt).localeCompare(String(a.entry.loggedAt)),
  )
}

// Whose name an entry carries: the vendor an expense was paid to, or the payer
// of income. (Trips have a route instead.)
const nameOf = (entry) => (entry.type === 'income' ? entry.fields.payer : entry.fields.vendor)

const figureOf = (entry) =>
  Number(entry.type === 'mileage' ? entry.fields.miles : entry.fields.amount) || 0

const samePurpose = (a, b) =>
  a.type === 'mileage'
    ? sameText(a.fields.purpose, b.fields.purpose)
    : sameText(a.fields.description, b.fields.description)

// How alike two routes are, in the direction travelled: from-to-from, and
// to-to-to. Reversed (a return leg) scores low on purpose.
function routeMatch(a, b) {
  return Math.min(similarity(a.from, b.from), similarity(a.to, b.to))
}

//
// Which of `pool` ({ id, files: [Blob] }) hold a file byte-for-byte identical
// to one of `files`. Only files of the same size are read and hashed, so
// attaching a photo costs nothing unless something already held is exactly as
// big. A photo taken twice is never identical; a screenshot, a PDF or a forwarded
// receipt attached twice is.
//
const hashes = new WeakMap()

async function fingerprint(blob) {
  let hash = hashes.get(blob)
  if (!hash) {
    hash = (async () => {
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    })()
    hashes.set(blob, hash)
  }
  return hash
}

export async function findDuplicateFiles(files, pool) {
  const matches = new Set()
  for (const file of files) {
    if (!file?.size) continue
    for (const known of pool) {
      if (matches.has(known.id)) continue
      for (const held of known.files ?? []) {
        if (held?.size !== file.size) continue
        if ((await fingerprint(held)) === (await fingerprint(file))) {
          matches.add(known.id)
          break
        }
      }
    }
  }
  return matches
}
