//
// The kinds of entry Bizlog logs, and what each is called and where it lives.
// Everything that used to ask "is this an expense?" and treat anything else as a
// trip asks here instead, so adding a kind means adding it to this one table
// rather than finding every place that assumed there were two.
//
//   tab       the Sheet tab its rows go in
//   noun      what it's called in a sentence ("Edit expense", "Delete this trip")
//   label     the same, capitalised, for a title
//   icon      the icon's name (see Icon.jsx), and iconClass the class that colours it
//   folder    the Drive folder its files go in, or null if it takes no files
//   module    the module that turns it on (see modules.js)
//
// A type that isn't here is a bug, not a trip: the lookups throw rather than
// guess, so a new kind that reaches an old code path fails loudly in tests.
//
export const ENTRY_TYPES = {
  expense: {
    tab: 'Expenses',
    noun: 'expense',
    label: 'Expense',
    icon: 'expense',
    iconClass: '',
    folder: 'Expenses',
    module: 'expenses',
  },
  mileage: {
    tab: 'Mileage',
    noun: 'trip',
    label: 'Mileage trip',
    icon: 'trip',
    iconClass: 'entry-icon-trip',
    folder: 'Trips',
    module: 'mileage',
  },
}

ENTRY_TYPES.income = {
  tab: 'Income',
  noun: 'income',
  label: 'Income',
  icon: 'income',
  iconClass: 'entry-icon-income',
  folder: null,
  module: 'income',
}

export const ENTRY_TYPE_IDS = Object.keys(ENTRY_TYPES)

export function entryType(type) {
  const found = ENTRY_TYPES[type]
  if (!found) throw new Error(`Unknown entry type "${type}"`)
  return found
}

export const tabOf = (type) => entryType(type).tab
export const nounOf = (type) => entryType(type).noun
export const labelOf = (type) => entryType(type).label
export const iconOf = (type) => entryType(type).icon
// The extra CSS class that colours an entry's icon ('' for the default).
export const iconClassOf = (type) => entryType(type).iconClass
// The Drive folder an entry type's files go in ('Expenses', 'Trips'), or null.
export const folderOf = (type) => entryType(type).folder
export const takesFiles = (type) => entryType(type).folder !== null

//
// What an entry is called in a list or a log: the vendor, the route, the payer.
// `arrow` is the word or symbol between a trip's ends ("→" on screen, "to" in a
// filename or a PDF, whose font can't draw the arrow). An entry saved before
// that was filled in says so, rather than showing as a blank line.
//
export function titleOf(entry, arrow = '→') {
  const f = entry.fields
  switch (entry.type) {
    case 'expense':
      return f.vendor || 'No vendor yet'
    case 'mileage':
      return f.from || f.to ? `${f.from || '…'} ${arrow} ${f.to || '…'}` : 'Trip, no route yet'
    case 'income':
      return f.payer || 'No payer yet'
    default:
      entryType(entry.type) // throws for a type that isn't registered
      return ''
  }
}
