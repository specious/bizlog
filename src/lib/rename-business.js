import { checkFile, folderNameFor, renameFile, sheetTitleFor } from './google-api.js'

//
// Renaming a business. Its name is also what its folder and Sheet are called in
// Drive (see folderNameFor and sheetTitleFor), so renaming it means renaming
// those too — and the person is shown which, before anything happens.
//
// Only a name Bizlog itself gave is changed. A folder or Sheet that's called
// something else — the person renamed it in Drive, or it was a file they already
// had and added by hand — is theirs, and is left exactly as it is. Nothing here
// ever touches what's inside them.
//
// This file is the deciding (pure, so it's tested) and the doing (the Drive
// calls). What's on screen lives in BusinessName.jsx.
//

// What the typed name is worth, against the business being renamed and the
// others: { name, error }. `name` is the text trimmed, as when a business is
// created. `error` is something to show beside the box, or null — including
// for "nothing to say yet" (empty, or unchanged), which only keeps Save off.
// Two businesses with the one name can't be told apart in the list or the top
// bar, so a name another has (in any capitals) is refused.
export function checkNewName(raw, business, businesses) {
  const name = raw.trim()
  if (!name || name === business.name) return { name, error: null }
  const clash = businesses.find(
    (b) => b.id !== business.id && b.name.toLowerCase() === name.toLowerCase(),
  )
  if (clash) {
    return { name, error: `You already have a business called “${clash.name}”.` }
  }
  return { name, error: null }
}

// The two things in Drive named after the business, in the order they're shown.
const TARGETS = [
  { role: 'folder', label: 'Folder', field: 'driveFolderId', nameFor: folderNameFor },
  { role: 'sheet', label: 'Sheet', field: 'spreadsheetId', nameFor: sheetTitleFor },
]

//
// What renaming would do to each. `found` is { folder, sheet }, each what
// checkFile said about it: { state, name }. Every target comes back as
//   { role, label, id, from, to, current, action }
// where `from` is the name Bizlog would have given it and `to` the name it
// would get, and `action` is one of
//   'rename'      — it has the old name Bizlog gave it, and will get the new one
//   'done'        — it already has the new name (a rename that was cut short)
//   'custom'      — it's called something else; left alone
//   'trashed'     — in Drive's trash; left alone, it can't be looked after there
//   'missing'     — Drive can't find it; nothing to rename
//   'unknown'     — it couldn't be looked at (no connection, say)
//
export function planRename(business, newName, found) {
  return TARGETS.map(({ role, label, field, nameFor }) => {
    const check = found[role] ?? { state: 'unknown' }
    const from = nameFor(business.name)
    const to = nameFor(newName)
    const base = { role, label, id: business[field], from, to, current: check.name ?? null }
    if (check.state === 'trashed') return { ...base, action: 'trashed' }
    if (check.state === 'missing') return { ...base, action: 'missing' }
    if (check.state !== 'ok') return { ...base, action: 'unknown' }
    if (check.name === to) return { ...base, action: 'done' }
    if (check.name === from) return { ...base, action: 'rename' }
    return { ...base, action: 'custom' }
  })
}

// Whether a plan can go ahead: only if everything could be looked at.
export const planIsReady = (plan) => plan.every((t) => t.action !== 'unknown')

// Looks at the folder and the Sheet. Never throws (see checkFile).
export async function lookAtFiles(business) {
  const [folder, sheet] = await Promise.all([
    checkFile(business.driveFolderId),
    checkFile(business.spreadsheetId),
  ])
  return { folder, sheet }
}

//
// Renames the folder and the Sheet in Drive to match `newName`, where they have
// the names Bizlog gave them. Looks again just before, since what was shown
// when the person began typing may be a while old. Returns the plan that was
// carried out. Throws, having changed nothing, if Drive couldn't be looked at;
// if a rename fails part-way, the ones that went through are put back (as far
// as Drive allows) and it throws.
//
// Safe to run again after any failure: whatever already has its new name is
// recognised as done.
//
export async function renameBusinessFiles(business, newName) {
  const plan = planRename(business, newName, await lookAtFiles(business))
  if (!planIsReady(plan)) {
    throw new Error('Couldn’t look at your Drive files just now — check your connection.')
  }
  const todo = plan.filter((t) => t.action === 'rename')
  const results = await Promise.allSettled(todo.map((t) => renameFile(t.id, t.to)))
  const failed = results.findIndex((r) => r.status === 'rejected')
  if (failed === -1) return plan

  // Back to how they were, so Drive and Bizlog still agree. If even that
  // fails the person is told what state it's in, and trying again finishes it.
  const succeeded = todo.filter((_, i) => results[i].status === 'fulfilled')
  const undone = await Promise.allSettled(succeeded.map((t) => renameFile(t.id, t.from)))
  const stuck = succeeded.filter((_, i) => undone[i].status === 'rejected')
  const reason = results[failed].reason
  const lead = `Couldn’t rename the ${noun(todo[failed])} in Drive — ${reason.message}.`
  const tail =
    stuck.length > 0
      ? ` The ${stuck.map(noun).join(' and ')} in Drive was renamed and couldn’t be put back — try again to finish.`
      : ' Nothing was renamed.'
  throw new Error(lead + tail, { cause: reason })
}

// "folder" and "Sheet", as the app's own text has them.
const noun = (target) => (target.role === 'sheet' ? 'Sheet' : 'folder')

// A line saying what happened in Drive, for the toast and the activity log.
export function describeOutcome(plan) {
  const renamed = plan.filter((t) => t.action === 'rename').map(noun)
  const left = plan.filter((t) => ['custom', 'trashed', 'missing'].includes(t.action))
  const parts = []
  if (renamed.length > 0) parts.push(`${renamed.join(' and ')} renamed in Drive`)
  if (left.length > 0) parts.push(`the ${left.map(noun).join(' and ')} left as it is`)
  return parts.join('; ')
}
