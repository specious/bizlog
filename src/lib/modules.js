//
// What a business tracks. Bizlog covers a good deal of what a sole proprietor's
// return asks for, and most people want some of it: someone who only needs
// their mileage shouldn't wade through receipts and meals, and someone who only
// logs expenses shouldn't be asked about vehicles. So each business turns the
// parts it uses on or off ("modules"), and everything else stays out of the way —
// no buttons, no summary sections, no hints about it.
//
// Turning one off only hides it. Nothing already in the Sheet is touched or
// deleted, and entries of a module that's off still show in the Ledger and the
// Summary, because records don't disappear from view just because the setting
// changed. Pure, so it's tested.
//
// The setting is stored on the business (`business.modules`, a list of ids), so
// it travels with the business list between a person's devices.
//

// In the order they're listed. `entryType` is what its entries are called in the
// data (a trip is 'mileage'); modules that keep year records rather than entries
// have none.
export const MODULES = [
  {
    id: 'expenses',
    label: 'Expenses',
    short: 'expenses',
    blurb: 'Receipts, meals, travel, gifts and the other costs of doing business.',
    entryType: 'expense',
  },
  {
    id: 'mileage',
    label: 'Mileage and vehicles',
    short: 'mileage',
    blurb: 'Business trips at the IRS rate, and what your return asks about each vehicle.',
    entryType: 'mileage',
  },
  {
    id: 'taxPayments',
    label: 'Estimated tax payments',
    short: 'tax payments',
    blurb: 'What you pay the IRS during the year, checked against what avoids a penalty.',
  },
  {
    id: 'homeOffice',
    label: 'Home office',
    short: 'home office',
    blurb: 'The deduction for the part of your home you use for the business.',
  },
  {
    id: 'assets',
    label: 'Assets, depreciation and amortization',
    short: 'assets',
    blurb: 'Equipment and other property you keep, and the deductions that follow from it.',
  },
  {
    id: 'income',
    label: 'Income',
    short: 'income',
    blurb: 'What you’re paid: client payments, platform earnings, tips.',
    entryType: 'income',
  },
]

const IDS = MODULES.map((m) => m.id)

// What a business that was made before this setting existed uses: what the app
// did then, so nothing appears or disappears under anyone.
export const DEFAULT_MODULES = ['expenses', 'mileage']

// What a business being created starts with ticked. Income is part of the
// usual picture, but only for a new business — an existing one isn't given a
// button it didn't have.
export const NEW_BUSINESS_MODULES = ['expenses', 'mileage', 'income']

// The ids worth keeping from a saved list, in registry order: known, once each.
// Null when nothing usable is left (a business has to track something).
export function normalizeModules(list) {
  if (!Array.isArray(list)) return null
  const kept = IDS.filter((id) => list.includes(id))
  return kept.length > 0 ? kept : null
}

// The modules a business uses: what it saved, or the defaults.
export const enabledModules = (business) =>
  normalizeModules(business?.modules) ?? [...DEFAULT_MODULES]

export const isEnabled = (business, id) => enabledModules(business).includes(id)

// A list of modules as a phrase: "Expenses", "Expenses and mileage",
// "Expenses, mileage and income".
export function describeModules(ids) {
  const names = MODULES.filter((m) => ids.includes(m.id)).map((m) => m.short)
  const phrase =
    names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return phrase.charAt(0).toUpperCase() + phrase.slice(1)
}

//
// The entry types worth offering in a filter: those of the modules that are on,
// and any type that has entries anyway (so switching a module off never hides
// what was logged). In registry order.
//
export function visibleTypes(business, presentTypes = []) {
  const on = new Set(
    MODULES.filter((m) => isEnabled(business, m.id) && m.entryType).map((m) => m.entryType),
  )
  return MODULES.map((m) => m.entryType).filter(
    (type) => type && (on.has(type) || presentTypes.includes(type)),
  )
}

// --- what there is to catch up on -------------------------------------------------------------

// The words for the way in and for an empty list, naming only what this
// business tracks.
export function catchUpWords(modules) {
  const receipts = modules.includes('expenses')
  const statement = receipts || modules.includes('income')
  const trips = modules.includes('mileage')
  const sources = [receipts && 'receipts', statement && 'a statement', trips && 'trips'].filter(
    Boolean,
  )
  const listed =
    sources.length > 2
      ? `${sources.slice(0, -1).join(', ')} or ${sources.at(-1)}`
      : sources.join(' or ')
  const older = receipts
    ? `older ${listed}`
    : statement
      ? `an older statement${trips ? ' or older trips' : ''}`
      : 'older trips'
  return {
    invite: `Catching up on ${older}?`,
    empty: `Your list is empty. Add ${listed} above to start.`,
  }
}
