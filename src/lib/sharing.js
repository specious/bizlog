import { createPermission, deletePermission, getDriveItem, listPermissions } from './google-api.js'

//
// Giving an accountant (or anyone) access to a business's records, from inside
// the app: the business folder in Drive, which holds the Expenses and Trips
// folders of receipts and the Sheet itself, so one grant covers all of it and
// everything added later. A Sheet that was added by hand and lives somewhere
// else is shared as well, so "access to the business" means all of it.
//
// Only two roles are offered, deliberately: view, and view-and-comment. An
// accountant who can edit rows is an accountant who can break the record
// the app relies on (see ledger.js's checks); they can always make their own
// copy of the Sheet.
//

export const ROLES = {
  reader: { label: 'View only', hint: 'Can open the Sheet and the receipts, and download them.' },
  commenter: {
    label: 'View and comment',
    hint: 'Can also leave comments on the Sheet, for questions about an entry.',
  },
}

const EMAIL = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/

export const normalizeEmail = (text) =>
  String(text ?? '')
    .trim()
    .toLowerCase()
export const isEmail = (text) => EMAIL.test(normalizeEmail(text))

// Google's errors for sharing, in words about what to do.
export function describeShareError(err) {
  const message = String(err?.message ?? err)
  if (/invalid|not a valid|emailAddress/i.test(message) && err?.status === 400) {
    return 'Google didn’t accept that email address — check it for typos.'
  }
  if (/shareOutNotPermitted|outside|organization|domain policy|administrator/i.test(message)) {
    return 'Your Google account’s administrator doesn’t allow sharing with that address.'
  }
  if (err?.status === 403 && /rate|too many/i.test(message)) {
    return 'Google is limiting how fast files can be shared — wait a minute and try again.'
  }
  if (err?.status === 403 || err?.status === 404) {
    return 'Bizlog can’t change who this is shared with — the folder may belong to someone else. You can share it from Google Drive directly.'
  }
  if (err?.status === undefined) return `Couldn’t reach Google — ${message}`
  return message
}

//
// What a business's sharing applies to: its folder, and its Sheet too if that
// isn't inside the folder (so would not inherit). `inFolder` is injectable
// for tests.
//
export async function sharingTargets(business, inFolder = defaultInFolder) {
  const targets = [{ id: business.driveFolderId, what: 'folder' }]
  if (business.spreadsheetId && business.spreadsheetId !== business.driveFolderId) {
    if (!(await inFolder(business.spreadsheetId, business.driveFolderId))) {
      targets.push({ id: business.spreadsheetId, what: 'Sheet' })
    }
  }
  return targets
}

async function defaultInFolder(fileId, folderId) {
  try {
    return Boolean((await getDriveItem(fileId)).parents?.includes(folderId))
  } catch {
    // Can't tell: treat it as outside, so it gets shared in its own right —
    // sharing it twice is harmless, leaving it unshared is not.
    return false
  }
}

//
// Who has access, as one row per person across all targets:
//   people: [{ email, name, role, owner, permissions: [{ fileId, id }] }]
//   anyone: the role "anyone with the link" has, or null
// `byTarget` is [{ id, permissions }] as Drive lists them. The owner comes
// first, then people by address. Groups and domains are shown by what they are.
//
export function summarizeAccess(byTarget) {
  const people = new Map()
  let anyone = null
  for (const { id: fileId, permissions } of byTarget) {
    for (const p of permissions) {
      if (p.type === 'anyone') {
        anyone = p.role
        continue
      }
      const key = p.emailAddress
        ? normalizeEmail(p.emailAddress)
        : `${p.type}:${p.displayName ?? p.id}`
      const row = people.get(key) ?? {
        email: p.emailAddress ?? '',
        name: p.displayName ?? '',
        role: p.role,
        type: p.type,
        owner: false,
        permissions: [],
      }
      row.owner ||= p.role === 'owner'
      // The most access any target gives them is what they have.
      if (ROLE_RANK[p.role] > ROLE_RANK[row.role]) row.role = p.role
      row.permissions.push({ fileId, id: p.id })
      people.set(key, row)
    }
  }
  const list = [...people.values()].sort(
    (a, b) => b.owner - a.owner || (a.email || a.name).localeCompare(b.email || b.name),
  )
  return { people: list, anyone }
}

const ROLE_RANK = { reader: 1, commenter: 2, writer: 3, fileOrganizer: 4, organizer: 4, owner: 5 }

export async function loadAccess(business) {
  const targets = await sharingTargets(business)
  const byTarget = await Promise.all(
    targets.map(async (t) => ({ id: t.id, permissions: await listPermissions(t.id) })),
  )
  return summarizeAccess(byTarget)
}

// Gives `email` access. Google emails them an invitation (with `message`, if
// given). The folder goes first: if that is refused, nothing else is tried,
// so a failure never leaves access half-granted.
export async function shareBusiness(business, { email, role, message }) {
  if (!ROLES[role]) throw new Error('Choose what they can do')
  const address = normalizeEmail(email)
  if (!isEmail(address)) throw new Error('That doesn’t look like an email address')
  const targets = await sharingTargets(business)
  for (const t of targets) {
    await createPermission(t.id, { email: address, role, message: message?.trim() || undefined })
  }
}

// Ends one person's access, everywhere it was granted. A grant that's already
// gone (a 404) is what was wanted.
export async function stopSharing(person) {
  if (person.owner) throw new Error('The owner’s access can’t be removed')
  for (const { fileId, id } of person.permissions) {
    try {
      await deletePermission(fileId, id)
    } catch (err) {
      if (err.status !== 404) throw err
    }
  }
}
