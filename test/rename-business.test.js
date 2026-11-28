import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The token comes from Google's sign-in script, so it's swapped out here —
// see provision.test.js.
mock.module(new URL('../src/lib/google-auth.js', import.meta.url).href, {
  exports: { getAccessToken: async () => 'token' },
})
const { folderNameFor, sheetTitleFor } = await import('../src/lib/google-api.js')
const { checkNewName, planRename, planIsReady, renameBusinessFiles, describeOutcome } =
  await import('../src/lib/rename-business.js')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const business = {
  id: 'b1',
  name: 'Acme',
  spreadsheetId: 'sheet',
  driveFolderId: 'folder',
  expensesFolderId: 'expenses',
  tripsFolderId: 'trips',
}

const ok = (name) => ({ state: 'ok', name })
const found = (folder, sheet) => ({ folder, sheet })

// ── the name ────────────────────────────────────────────────────────────

test('what Drive items are called comes from the one place', () => {
  assert.equal(folderNameFor('Acme'), 'Acme')
  assert.equal(sheetTitleFor('Acme'), 'Bizlog — Acme')
})

test('a new name is trimmed, and empty or unchanged says nothing', () => {
  const list = [business]
  assert.deepEqual(checkNewName('  Acme Co  ', business, list), { name: 'Acme Co', error: null })
  assert.deepEqual(checkNewName('   ', business, list), { name: '', error: null })
  assert.deepEqual(checkNewName(' Acme ', business, list), { name: 'Acme', error: null })
})

test('a name another business has is refused, in any capitals', () => {
  const other = { ...business, id: 'b2', name: 'Side Gig' }
  const result = checkNewName('side gig', business, [business, other])
  assert.match(result.error, /already have a business called “Side Gig”/)
})

test('changing only the capitals of its own name is allowed', () => {
  assert.deepEqual(checkNewName('ACME', business, [business]), { name: 'ACME', error: null })
})

// ── the plan ────────────────────────────────────────────────────────────

const actions = (plan) => Object.fromEntries(plan.map((t) => [t.role, t.action]))

test('what Bizlog named is renamed', () => {
  const plan = planRename(business, 'Acme Co', found(ok('Acme'), ok('Bizlog — Acme')))
  assert.deepEqual(actions(plan), { folder: 'rename', sheet: 'rename' })
  assert.deepEqual(
    plan.map((t) => [t.id, t.from, t.to]),
    [
      ['folder', 'Acme', 'Acme Co'],
      ['sheet', 'Bizlog — Acme', 'Bizlog — Acme Co'],
    ],
  )
})

test('what the person named themselves is left alone', () => {
  const plan = planRename(business, 'Acme Co', found(ok('2026 taxes'), ok('Bizlog — Acme')))
  assert.deepEqual(actions(plan), { folder: 'custom', sheet: 'rename' })
  assert.equal(plan[0].current, '2026 taxes')
})

test('what already has the new name is recognised as done', () => {
  const plan = planRename(business, 'Acme Co', found(ok('Acme Co'), ok('Bizlog — Acme')))
  assert.deepEqual(actions(plan), { folder: 'done', sheet: 'rename' })
})

test('a trashed, missing or unlooked-at item is not renamed', () => {
  const plan = planRename(
    business,
    'Acme Co',
    found({ state: 'trashed', name: 'Acme' }, { state: 'missing' }),
  )
  assert.deepEqual(actions(plan), { folder: 'trashed', sheet: 'missing' })
  assert.equal(planIsReady(plan), true)
  const unknown = planRename(business, 'Acme Co', found({ state: 'unknown' }, ok('Bizlog — Acme')))
  assert.equal(actions(unknown).folder, 'unknown')
  assert.equal(planIsReady(unknown), false)
})

// ── doing it ────────────────────────────────────────────────────────────

// A Drive with files by id. `failRename(id, name)` makes that rename fail.
function fakeDrive(files, { failRename = () => false, failLook = () => false } = {}) {
  const renames = []
  globalThis.fetch = async (url, opts = {}) => {
    const id = url.split('/files/')[1].split('?')[0]
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
    if (opts.method === 'PATCH') {
      const { name } = JSON.parse(opts.body)
      renames.push({ id, name })
      if (failRename(id, name)) return reply({ error: { message: 'no thanks' } }, 403)
      files[id] = { ...files[id], name }
      return reply({ id, name })
    }
    if (failLook(id)) return reply({ error: { message: 'down' } }, 503)
    if (!files[id]) return reply({ error: { message: 'gone' } }, 404)
    return reply({ id, ...files[id] })
  }
  return renames
}

const drive = () => ({
  folder: { name: 'Acme', mimeType: 'folder', trashed: false },
  sheet: { name: 'Bizlog — Acme', mimeType: 'sheet', trashed: false },
})

test('renaming sets the folder and the Sheet to the new names', async () => {
  const files = drive()
  fakeDrive(files)
  const plan = await renameBusinessFiles(business, 'Acme Co')
  assert.equal(files.folder.name, 'Acme Co')
  assert.equal(files.sheet.name, 'Bizlog — Acme Co')
  assert.equal(describeOutcome(plan), 'folder and Sheet renamed in Drive')
})

test('a folder the person named themselves is not touched', async () => {
  const files = drive()
  files.folder.name = '2026 taxes'
  const renames = fakeDrive(files)
  const plan = await renameBusinessFiles(business, 'Acme Co')
  assert.deepEqual(renames, [{ id: 'sheet', name: 'Bizlog — Acme Co' }])
  assert.equal(files.folder.name, '2026 taxes')
  assert.equal(describeOutcome(plan), 'Sheet renamed in Drive; the folder left as it is')
})

test('it looks again at save time rather than trusting an earlier look', async () => {
  const files = drive()
  fakeDrive(files)
  files.sheet.name = 'My own name' // changed in Drive after the box opened
  await renameBusinessFiles(business, 'Acme Co')
  assert.equal(files.sheet.name, 'My own name')
  assert.equal(files.folder.name, 'Acme Co')
})

test('if Drive can’t be looked at, nothing is renamed', async () => {
  const files = drive()
  const renames = fakeDrive(files, { failLook: (id) => id === 'sheet' })
  await assert.rejects(renameBusinessFiles(business, 'Acme Co'), /Couldn’t look at your Drive/)
  assert.deepEqual(renames, [])
})

test('a rename that fails puts back the one that went through', async () => {
  const files = drive()
  const renames = fakeDrive(files, { failRename: (id) => id === 'sheet' })
  await assert.rejects(
    renameBusinessFiles(business, 'Acme Co'),
    /Couldn’t rename the Sheet in Drive — .*no thanks.*\. Nothing was renamed\./s,
  )
  assert.equal(files.folder.name, 'Acme')
  assert.equal(files.sheet.name, 'Bizlog — Acme')
  assert.deepEqual(renames.at(-1), { id: 'folder', name: 'Acme' })
})

test('if putting it back fails too, the person is told what state it is in', async () => {
  const files = drive()
  fakeDrive(files, { failRename: (id, name) => id === 'sheet' || name === 'Acme' })
  await assert.rejects(
    renameBusinessFiles(business, 'Acme Co'),
    /folder in Drive was renamed and couldn’t be put back/,
  )
  assert.equal(files.folder.name, 'Acme Co')
})

test('trying again after a cut-short rename finishes it', async () => {
  const files = drive()
  files.folder.name = 'Acme Co' // renamed by an attempt that didn't finish
  const renames = fakeDrive(files)
  const plan = await renameBusinessFiles(business, 'Acme Co')
  assert.deepEqual(renames, [{ id: 'sheet', name: 'Bizlog — Acme Co' }])
  assert.deepEqual(actions(plan), { folder: 'done', sheet: 'rename' })
})
