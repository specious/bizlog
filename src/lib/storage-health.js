//
// Is the business's home in Google still there? Each business is four
// things in Drive — a folder, the Expenses and Trips folders inside it, and
// the Sheet — and any of them can go missing without the app being told:
// someone tidies Drive, empties the trash, or signs in with the wrong
// account. Every one of those used to surface as a raw "Google API error
// (404)" on whichever screen touched Drive first. This turns what a check
// found into one diagnosis a person can act on, with the exact choices that
// are valid for it. Pure, so it's tested; the Drive calls live in
// google-api.js (checkFile) and the repair actions in storage-repair.js.
//
// A `check` is the result of looking at one resource:
//   { state, name?, trashed?, explicitlyTrashed?, unset? }
//   state — 'ok' | 'trashed' | 'missing' | 'unknown'
//     trashed  — in Drive's trash (still reachable, still recoverable)
//     missing  — Google says it doesn't exist (or isn't this account's), or
//                the business has no ID for it at all (`unset`)
//     unknown  — the check itself failed (offline, rate limit): say nothing
//   explicitlyTrashed — the file itself was trashed, rather than a folder
//     above it. Restoring is done on those; the rest come back with them.
// `tabs` is separate, for a Sheet that is itself fine: the titles it has.
//

// The four places, in the order a person thinks of them.
export const ROLES = ['sheet', 'folder', 'expenses', 'trips']

export const ROLE_LABEL = {
  sheet: 'Sheet',
  folder: 'Business folder',
  expenses: 'Expenses folder',
  trips: 'Trips folder',
}

// Where each role's ID lives on a business record.
export const ROLE_FIELD = {
  sheet: 'spreadsheetId',
  folder: 'driveFolderId',
  expenses: 'expensesFolderId',
  trips: 'tripsFolderId',
}

export const REQUIRED_TABS = ['Expenses', 'Mileage']

// The roles that have an ID to look up. A business set up by hand, or from
// before a folder existed under its present name, may have none for a role;
// that isn't something Drive can be asked about, so it's reported as `unset`
// (see storage-repair.js checkBusiness) and can be created like anything
// else that's missing.
export function rolesToCheck(business) {
  return ROLES.filter((role) => Boolean(business[ROLE_FIELD[role]]))
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Joins ["a", "b", "c"] as "a, b and c".
function list(items) {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

//
// What the checks add up to. `checks` is { sheet, folder, expenses, trips }
// (a role with nothing to check is absent); `tabs` is the Sheet's tab
// titles, or null if they couldn't be read.
//
// Result:
//   status    — 'ok' | 'unknown' | 'problem'
//   kind      — for a problem, the headline case: 'trashed' | 'missing' |
//               'partial' | 'tabs'
//   problems  — [{ role, state }] for every role that isn't fine
//   missingTabs — tab titles the Sheet should have and doesn't
//   title, detail — the plain-language headline for the strip
//   reason — the same thing as a clause: "its Drive files are in the trash"
//   tone — 'warn' while it's all recoverable from the trash, else 'error'
//   restorable — roles to untrash (the explicitly trashed ones)
//   recreatable — roles that can be rebuilt from nothing
//
export function diagnose(business, checks, tabs = null) {
  const roles = ROLES
  const seen = roles.filter((role) => checks[role])

  const problems = seen
    .filter((role) => checks[role].state === 'trashed' || checks[role].state === 'missing')
    .map((role) => ({ role, state: checks[role].state }))

  const missingTabs =
    checks.sheet?.state === 'ok' && tabs ? REQUIRED_TABS.filter((tab) => !tabs.includes(tab)) : []

  if (problems.length === 0 && missingTabs.length === 0) {
    const unknown = seen.some((role) => checks[role].state === 'unknown')
    return { status: unknown ? 'unknown' : 'ok', problems: [], missingTabs: [] }
  }

  const trashed = problems.filter((p) => p.state === 'trashed').map((p) => p.role)
  const missing = problems.filter((p) => p.state === 'missing').map((p) => p.role)
  const names = (roles) => list(roles.map((role) => ROLE_LABEL[role].toLowerCase()))
  const everyChecked = problems.length === seen.length

  let kind
  let title
  let detail
  let reason
  if (problems.length === 0) {
    kind = 'tabs'
    reason = 'the Sheet is missing a tab'
    title = `Your Sheet is missing its ${list(missingTabs)} ${missingTabs.length === 1 ? 'tab' : 'tabs'}`
    detail = 'New entries have nowhere to go until they’re put back.'
  } else if (missing.length === 0) {
    kind = 'trashed'
    reason = 'its Drive files are in the trash'
    title = everyChecked
      ? 'Your business is in the Drive trash'
      : `The ${names(trashed)} is in the Drive trash`
    detail =
      'Nothing is lost yet — restoring it from the trash puts everything back exactly as it was.'
  } else if (trashed.length === 0 && missing.every((role) => checks[role].unset)) {
    kind = 'missing'
    reason = 'a folder was never set up'
    title = `The ${names(missing)} ${missing.length === 1 ? 'hasn’t' : 'haven’t'} been set up`
    detail = 'Receipts can’t be filed until it exists. Bizlog can create it now.'
  } else if (trashed.length === 0) {
    kind = 'missing'
    reason = 'its Drive files are missing'
    title = everyChecked
      ? 'Your business’s Drive files are gone'
      : `The ${names(missing)} is gone from Drive`
    detail = 'Google can’t find it. It was deleted for good, or it belongs to a different account.'
  } else {
    kind = 'partial'
    reason = 'some of its Drive files are missing or in the trash'
    title = 'Some of your Drive files are gone or in the trash'
    detail = `${list(trashed.map((r) => ROLE_LABEL[r]))} in the trash; ${list(missing.map((r) => ROLE_LABEL[r]))} gone for good.`
  }

  return {
    status: 'problem',
    kind,
    problems,
    missingTabs,
    title,
    detail,
    reason,
    // Every checked thing is affected, not just some (and not merely unset).
    everything: everyChecked && !missing.every((role) => checks[role].unset),
    // Trash is recoverable; anything gone for good is not.
    tone: kind === 'trashed' ? 'warn' : 'error',
    restorable: trashed.filter((role) => checks[role].explicitlyTrashed !== false),
    // Only trashed-via-a-parent items are restored along with it; if the
    // folder holding them is missing for good they need rebuilding too.
    recreatable: missing,
  }
}

//
// The roles whose checks say "trashed" but not "on its own": they ride
// along with a trashed folder above them. If that folder isn't one of ours
// (someone trashed a parent we don't track), nothing here can restore them,
// and the honest answer is to send the person to the trash itself.
//
export function restoreTargets(checks, roles) {
  const own = roles.filter(
    (role) => checks[role]?.state === 'trashed' && checks[role].explicitlyTrashed,
  )
  if (own.length > 0) return own
  // Nothing was trashed directly, so a folder we don't track is the one in
  // the trash. Try the business folder (then the rest); the caller verifies
  // whether that was enough.
  return roles.filter((role) => checks[role]?.state === 'trashed')
}

// "Entries on this device that will go out once this is fixed", for the
// reassurance line. `counts` is { pending, syncing, failed } for the business.
export function heldNote(counts) {
  const n = (counts?.pending || 0) + (counts?.syncing || 0) + (counts?.failed || 0)
  if (n === 0) return null
  return `${plural(n, 'entry', 'entries')} on this device ${n === 1 ? 'is' : 'are'} safe and will send as soon as this is fixed.`
}

//
// The wording for a wrong-account guess. Drive says 404 for a file that
// belongs to someone else's account exactly as it does for a deleted one, so
// when everything is "missing" at once the account is as likely a cause as
// deletion — and the cheapest thing to check. (If even one thing is still
// found, the account is the right one, and the hint would only mislead.)
//
export function accountHint(diagnosis, email) {
  if (diagnosis.kind !== 'missing' || !diagnosis.everything || !email) return null
  return `You're signed in as ${email}. If your files are in a different Google account, sign in with that one instead.`
}
