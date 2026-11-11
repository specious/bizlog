import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let calls
let failOn
const url = (p) => new URL(`../src/lib/${p}`, import.meta.url).href
mock.module(url('google-api.js'), {
  exports: {
    getDriveItem: async () => ({ parents: ['folder'] }),
    listPermissions: async (id) => [
      { id: `p-${id}`, type: 'user', role: 'owner', emailAddress: 'me@x.com' },
    ],
    createPermission: async (id, args) => {
      calls.push(['create', id, args.email, args.role])
      if (failOn === id) throw Object.assign(new Error('nope'), { status: 403 })
    },
    deletePermission: async (id, perm) => {
      calls.push(['delete', id, perm])
      if (failOn === perm) throw Object.assign(new Error('gone'), { status: 404 })
    },
  },
})
const sharing = await import('../src/lib/sharing.js')

beforeEach(() => {
  calls = []
  failOn = null
})

const business = { driveFolderId: 'folder', spreadsheetId: 'sheet' }

test('email addresses are checked and tidied before anything is sent', () => {
  assert.equal(sharing.normalizeEmail('  Ann@Example.COM '), 'ann@example.com')
  assert.ok(sharing.isEmail('ann@example.com'))
  assert.ok(!sharing.isEmail('ann@example'))
  assert.ok(!sharing.isEmail('ann example@x.com'))
  assert.ok(!sharing.isEmail('a@b.com, c@d.com'))
  assert.ok(!sharing.isEmail(''))
})

test('one grant on the folder covers a Sheet inside it; a Sheet elsewhere is shared too', async () => {
  assert.deepEqual(await sharing.sharingTargets(business, async () => true), [
    { id: 'folder', what: 'folder' },
  ])
  assert.deepEqual(
    (await sharing.sharingTargets(business, async () => false)).map((t) => t.id),
    ['folder', 'sheet'],
  )
  // Not being able to tell is treated as "elsewhere": shared twice beats not at all.
  assert.equal(
    (await sharing.sharingTargets(business)).length,
    1,
    'the default check sees the Sheet in the folder',
  )
})

test('sharing grants the role to the folder and stops at the first refusal', async () => {
  await sharing.shareBusiness(
    { ...business, spreadsheetId: 'folder' },
    { email: ' CPA@firm.com ', role: 'reader' },
  )
  assert.deepEqual(calls, [['create', 'folder', 'cpa@firm.com', 'reader']])

  calls = []
  failOn = 'folder'
  await assert.rejects(
    sharing.shareBusiness(business, { email: 'cpa@firm.com', role: 'commenter' }),
    /nope/,
  )
  assert.equal(calls.length, 1, 'the second target is not attempted after the first is refused')
})

test('edit access cannot be granted from here, and bad input is refused before Google is asked', async () => {
  await assert.rejects(
    sharing.shareBusiness(business, { email: 'a@b.co', role: 'writer' }),
    /Choose what/,
  )
  await assert.rejects(
    sharing.shareBusiness(business, { email: 'nope', role: 'reader' }),
    /email address/,
  )
  assert.deepEqual(calls, [])
})

test('access is summarised per person across targets, owner first, with link sharing called out', () => {
  const access = sharing.summarizeAccess([
    {
      id: 'folder',
      permissions: [
        {
          id: '1',
          type: 'user',
          role: 'reader',
          emailAddress: 'Cpa@firm.com',
          displayName: 'C. P. A.',
        },
        { id: '2', type: 'user', role: 'owner', emailAddress: 'me@x.com' },
        { id: '3', type: 'anyone', role: 'reader' },
      ],
    },
    {
      id: 'sheet',
      permissions: [{ id: '4', type: 'user', role: 'commenter', emailAddress: 'cpa@firm.com' }],
    },
  ])
  assert.equal(access.anyone, 'reader')
  assert.deepEqual(
    access.people.map((p) => [p.email.toLowerCase(), p.role, p.owner]),
    [
      ['me@x.com', 'owner', true],
      ['cpa@firm.com', 'commenter', false],
    ],
  )
  assert.deepEqual(access.people[1].permissions, [
    { fileId: 'folder', id: '1' },
    { fileId: 'sheet', id: '4' },
  ])
})

test('removing access removes every grant, treats an already-removed one as done, and never the owner', async () => {
  const person = {
    owner: false,
    permissions: [
      { fileId: 'folder', id: 'a' },
      { fileId: 'sheet', id: 'b' },
    ],
  }
  failOn = 'a'
  await sharing.stopSharing(person)
  assert.deepEqual(calls, [
    ['delete', 'folder', 'a'],
    ['delete', 'sheet', 'b'],
  ])
  await assert.rejects(sharing.stopSharing({ owner: true, permissions: [] }), /owner/)
})

test('Google’s refusals are explained in terms of what to do', () => {
  const say = (status, message) =>
    sharing.describeShareError(Object.assign(new Error(message), { status }))
  assert.match(say(400, 'Invalid value for emailAddress'), /typos/)
  assert.match(say(403, 'shareOutNotPermitted'), /administrator/)
  assert.match(say(403, 'The user does not have sufficient permissions'), /Google Drive directly/)
  assert.match(say(403, 'Rate Limit Exceeded: sharingRateLimitExceeded'), /minute/)
  assert.match(
    sharing.describeShareError(new TypeError('Failed to fetch')),
    /Couldn’t reach Google/,
  )
})
