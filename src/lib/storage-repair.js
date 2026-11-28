import {
  EXPENSES_FOLDER_NAME,
  TRIPS_FOLDER_NAME,
  checkFile,
  createDriveFolder,
  createSpreadsheet,
  ensureHomeFolder,
  ensureTabs,
  folderNameFor,
  getTabSheetIds,
  moveFileIntoFolder,
  sheetTitleFor,
  untrashFile,
} from './google-api.js'
import { logActivity } from './activity.js'
import {
  ROLES,
  ROLE_FIELD,
  ROLE_LABEL,
  diagnose,
  restoreTargets,
  rolesToCheck,
} from './storage-health.js'
import { setStorageHealth, storageHealth } from './store.js'

//
// The Drive half of keeping a business's files in order: looking at them,
// and the three things a person can choose to do about what's wrong —
// restore from the trash, rebuild what's gone, or point at a replacement.
// storage-health.js decides what a set of findings means; this does the
// asking and the fixing. Every step is recorded in the activity log, since
// "what did the app just do to my Drive?" deserves an answer.
//

// Looks at every Drive thing the business should have, in parallel. Never
// throws — a check that can't be answered is recorded as 'unknown'.
export async function checkBusiness(business) {
  const roles = rolesToCheck(business)
  const found = await Promise.all(roles.map((role) => checkFile(business[ROLE_FIELD[role]])))
  const checks = Object.fromEntries(roles.map((role, i) => [role, found[i]]))
  // A role with no ID isn't something to ask Drive about: it was never set
  // up (a hand-added business, or one from before the folder had its
  // present name). Reported as missing so it can be created like the rest.
  for (const role of ROLES) {
    if (!checks[role]) checks[role] = { state: 'missing', unset: true }
  }
  let tabs = null
  if (checks.sheet?.state === 'ok') {
    tabs = await getTabSheetIds(business.spreadsheetId)
      .then((ids) => Object.keys(ids))
      .catch(() => null)
  }
  return { checkedAt: Date.now(), checks, tabs, diagnosis: diagnose(business, checks, tabs) }
}

const MIN_RECHECK_MS = 20 * 1000

// Called with the business when its files go from not-in-order to in order —
// the app's cue to retry what failed meanwhile and send what's waiting. A
// hook rather than an import because that lives with the app's sync, which
// this knows nothing of.
let onRecovered = () => {}
export function setRecoveryHandler(fn) {
  onRecovered = fn
}

//
// checkBusiness, remembered for the screens that show it. A check made a
// moment ago is reused unless `force` — the app asks at launch, on coming
// back to it, and before sending, which can all land together.
//
export async function refreshHealth(business, { force = false } = {}) {
  const last = storageHealth()[business.id]
  if (!force && last && Date.now() - last.checkedAt < MIN_RECHECK_MS) return last
  const result = await checkBusiness(business)
  const was = last?.diagnosis
  const now = result.diagnosis
  // A check that couldn't be answered (a dropped connection) says nothing:
  // it must neither raise an alarm nor clear one.
  if (now.status === 'unknown' && last) return last
  let recovered = false
  if (now.status === 'problem' && (was?.status !== 'problem' || was.kind !== now.kind)) {
    logActivity('warn', `${business.name}: ${now.title}`)
  } else if (now.status === 'ok' && was?.status === 'problem') {
    logActivity('info', `${business.name}: Drive files are back in order`)
    recovered = true
  }
  setStorageHealth((all) => ({ ...all, [business.id]: result }))
  // After the store knows, so whatever this starts sees the business as fine.
  if (recovered) onRecovered(business)
  return result
}

//
// Restore from the trash. A folder comes back with everything inside it, so
// the business folder goes first and the rest are only touched if they're
// still in the trash afterwards. Re-checks at the end rather than trusting
// the calls: if a folder above ours (one we don't track) is what's in the
// trash, restoring ours can quietly not take, and the person is told so.
// Returns the fresh result.
//
export async function restoreFromTrash(business, result) {
  const roles = Object.keys(result.checks)
  const order = ['folder', 'expenses', 'trips', 'sheet']
  const targets = restoreTargets(result.checks, roles).sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  )
  for (const role of targets) {
    const id = business[ROLE_FIELD[role]]
    // Already back, because a folder restored a moment ago brought it.
    if (role !== targets[0] && (await checkFile(id)).state !== 'trashed') continue
    await untrashFile(id)
    logActivity(
      'info',
      `${business.name}: restored the ${ROLE_LABEL[role].toLowerCase()} from the trash`,
    )
  }
  return refreshHealth(business, { force: true })
}

//
// Rebuild what's gone for good, keeping everything that's still there. The
// folder first (the rest lives in it), then the subfolders and the Sheet.
// Returns { patch, result } — `patch` is the new IDs for the business
// record, `result` the fresh check — or throws, having changed nothing the
// caller has to undo (a half-done rebuild is simply picked up by the next
// check, which will show whatever's still missing).
//
export async function recreateMissing(business, result) {
  const missing = new Set(
    result.diagnosis.problems.filter((p) => p.state === 'missing').map((p) => p.role),
  )
  const patch = {}
  const build = async (role, make) => {
    const created = await make()
    logActivity('info', `${business.name}: created a new ${ROLE_LABEL[role].toLowerCase()}`)
    return created
  }

  let folderId = business.driveFolderId
  if (missing.has('folder')) {
    const home = await ensureHomeFolder()
    folderId = (
      await build('folder', () => createDriveFolder(folderNameFor(business.name), home.id))
    ).id
    patch.driveFolderId = folderId
  }
  if (missing.has('expenses')) {
    patch.expensesFolderId = (
      await build('expenses', () => createDriveFolder(EXPENSES_FOLDER_NAME, folderId))
    ).id
  }
  if (missing.has('trips')) {
    patch.tripsFolderId = (
      await build('trips', () => createDriveFolder(TRIPS_FOLDER_NAME, folderId))
    ).id
  }
  if (missing.has('sheet')) {
    const sheet = await build('sheet', () => createSpreadsheet(sheetTitleFor(business.name)))
    await moveFileIntoFolder(sheet.spreadsheetId, folderId)
    patch.spreadsheetId = sheet.spreadsheetId
  } else if (missing.has('folder') && result.checks.sheet?.state === 'ok') {
    // The Sheet outlived its folder (it had been moved out); bring it home.
    await moveFileIntoFolder(business.spreadsheetId, folderId)
  }
  return { patch }
}

// Puts back a Sheet's lost Expenses/Mileage tab. Returns the titles added.
export async function restoreTabs(business) {
  const added = await ensureTabs(business.spreadsheetId)
  if (added.length > 0) {
    logActivity('info', `${business.name}: put back the ${added.join(' and ')} tab in the Sheet`)
  }
  return added
}

//
// Pointing at a replacement the person chose in Drive's Picker. A Sheet is
// given any missing tabs so it can be used as it is; a folder is taken as
// it is. Returns the patch for the business record.
//
export async function relink(business, role, picked) {
  if (role === 'sheet') await ensureTabs(picked.id)
  logActivity(
    'info',
    `${business.name}: now using "${picked.name}" as the ${ROLE_LABEL[role].toLowerCase()}`,
  )
  return { [ROLE_FIELD[role]]: picked.id }
}
