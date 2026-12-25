import { normalizeText, similarity } from './duplicates.js'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from './categories.js'
import { INCOME_KINDS } from './income.js'

//
// How a vendor (or payer) was logged before: for filling in what was said about
// it last time, and for suggesting its name. Apart from catch-up.js because the
// everyday expense form uses it too, and that's loaded with the app. Pure, so
// it's tested. `known` is the entries this device knows (see known-entries.js).
//

const MATCH = 0.85

const nameOf = (entry) => (entry.type === 'income' ? entry.fields.payer : entry.fields.vendor)

// The entries to learn from: of that kind, and not on their way to being deleted.
function ofKind(kind, known) {
  const type = kind === 'income' ? 'income' : 'expense'
  return known.filter((e) => e.type === type && !e.deleting)
}

const latestFirst = (a, b) =>
  String(b.loggedAt ?? '').localeCompare(String(a.loggedAt ?? '')) ||
  String(b.fields.date).localeCompare(String(a.fields.date))

//
// How the same vendor (or payer) was last logged: its category, how it was paid,
// and its business purpose — or for income its kind and how it was received.
// From the most recently logged of the entries whose name is much like `name`.
// Null when nothing is, or when what it has is empty.
//
export function suggestFromHistory(name, kind, known) {
  const entry = ofKind(kind, known)
    .filter((e) => similarity(name, nameOf(e)) >= MATCH)
    .sort(latestFirst)[0]
  if (!entry) return null
  const pick =
    entry.type === 'income'
      ? { kind: entry.fields.kind, receivedVia: entry.fields.receivedVia }
      : {
          category: entry.fields.category,
          paymentMethod: entry.fields.paymentMethod,
          description: entry.fields.description,
        }
  const filled = Object.fromEntries(Object.entries(pick).filter(([, v]) => v))
  return Object.keys(filled).length === 0 ? null : { entry, ...filled }
}

//
// That, as a form takes it: { name, values }, with the form's own field names (a
// payment method by its id) and only values the form can show, or null.
//
export function historyFill(name, kind, known) {
  const found = suggestFromHistory(name, kind, known)
  if (!found) return null
  const values = {}
  if (kind === 'income') {
    if (INCOME_KINDS.some((k) => k.id === found.kind)) values.kind = found.kind
    if (found.receivedVia) values.receivedVia = found.receivedVia
  } else {
    if (EXPENSE_CATEGORIES.includes(found.category)) values.category = found.category
    const method = PAYMENT_METHODS.find((m) => m.label === found.paymentMethod)
    if (method) values.paymentMethod = method.id
    if (found.description) values.description = found.description
  }
  if (Object.keys(values).length === 0) return null
  return { name: nameOf(found.entry), values }
}

//
// For a name as it's typed: (name) => historyFill's answer for the very same
// name (case, punctuation and store numbers aside), not merely one much like it,
// which would change things under the person's hands. Entries are sorted by name
// once, so that each keystroke looks up only its own.
//
export function historyLookup(kind, known) {
  const byName = new Map()
  for (const entry of ofKind(kind, known)) {
    const key = normalizeText(nameOf(entry))
    if (!key) continue
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push(entry)
  }
  return (name) => historyFill(name, kind, byName.get(normalizeText(name)) ?? [])
}

const FILLED_WORDS = {
  category: 'category',
  paymentMethod: 'how you paid',
  description: 'business purpose',
  kind: 'kind',
  receivedVia: 'how it was received',
}

// Says what history filled in, so it's known not to have been typed. Takes
// { name, values }, as from historyFill.
export const historyNote = ({ name, values }) =>
  `Filled in from your earlier entry for ${name}: ${Object.keys(values)
    .map((key) => FILLED_WORDS[key])
    .join(', ')}. Change anything that’s different this time.`

// The vendors (or payers) logged before, each once, the latest first — what the
// name box suggests.
export function knownNames(kind, known) {
  const names = new Map()
  for (const entry of ofKind(kind, known).sort(latestFirst)) {
    const name = String(nameOf(entry) ?? '').trim()
    const key = normalizeText(name)
    if (key && !names.has(key)) names.set(key, name)
  }
  return [...names.values()]
}
