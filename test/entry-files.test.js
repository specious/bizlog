import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeEntryFiles, localFilesOf } from '../src/lib/entry-files.js'

const file = (name, size = 10) => ({ name, size, type: 'image/jpeg' })

test('an entry with recorded attachments uses them — they outlive syncing', () => {
  const attachments = [{ name: 'a.jpg', size: 5, type: 'image/jpeg', thumb: null }]
  const out = describeEntryFiles({ attachments, files: [], evidenceUrl: 'https://x' })
  assert.deepEqual(out, { files: attachments, unknownCount: false })
})

test('an entry queued before attachments were tracked is described from its local files', () => {
  const out = describeEntryFiles({ files: [file('a.jpg', 7), file('b.jpg', 9)] })
  assert.deepEqual(
    out.files.map((f) => [f.name, f.size, f.thumb]),
    [
      ['a.jpg', 7, null],
      ['b.jpg', 9, null],
    ],
  )
  assert.equal(out.unknownCount, false)
})

test('an old single `photo` counts as one local file', () => {
  assert.deepEqual(localFilesOf({ photo: file('p.jpg') }).length, 1)
  assert.deepEqual(localFilesOf({ files: [], photo: null }), [])
})

test('a synced entry from before attachments were tracked only knows that something is attached', () => {
  assert.deepEqual(describeEntryFiles({ files: [], evidenceUrl: 'https://drive/x' }), {
    files: [],
    unknownCount: true,
  })
})

test('an entry with no files and no link has nothing to show', () => {
  assert.deepEqual(describeEntryFiles({ files: [] }), { files: [], unknownCount: false })
})
