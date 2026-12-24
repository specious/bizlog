import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  describeEntryFiles,
  filesDiffer,
  localFilesOf,
  receiptsLost,
} from '../src/lib/entry-files.js'

const file = (name, size = 10) => ({ name, size, type: 'image/jpeg' })

test('an entry with recorded attachments uses them — they outlive syncing', () => {
  const attachments = [{ name: 'a.jpg', size: 5, type: 'image/jpeg', thumb: null }]
  const out = describeEntryFiles({ attachments, files: [], evidenceUrl: 'https://x' })
  assert.deepEqual(out, { files: attachments, unknownCount: false, lost: false })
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
    lost: false,
  })
})

test('an entry with no files and no link has nothing to show', () => {
  assert.deepEqual(describeEntryFiles({ files: [] }), {
    files: [],
    unknownCount: false,
    lost: false,
  })
})

const thumbs = [{ name: 'a.jpg', size: 5, type: 'image/jpeg', thumb: null }]

test('a synced entry that remembers files but has none anywhere has lost its receipts', () => {
  assert.equal(receiptsLost({ status: 'synced', attachments: thumbs, files: [] }), true)
  assert.equal(receiptsLost({ status: 'synced', receiptsLost: true, attachments: [] }), true)
  assert.equal(describeEntryFiles({ status: 'synced', attachments: thumbs }).lost, true)
})

test('having a link in Drive, or the files here, or never having had any, is not lost', () => {
  const synced = { status: 'synced', attachments: thumbs }
  assert.equal(receiptsLost({ ...synced, evidenceUrl: 'https://drive/x' }), false)
  assert.equal(receiptsLost({ ...synced, files: [file('a.jpg')] }), false)
  assert.equal(receiptsLost({ status: 'synced', attachments: [] }), false)
})

test('an entry still waiting to send is not lost — its files are on the way', () => {
  assert.equal(receiptsLost({ status: 'pending', attachments: thumbs, files: [] }), false)
})

test('files a form opened with are not a change until one is added, removed or swapped', () => {
  const [a, b] = [{ name: 'a.jpg' }, { name: 'b.jpg' }]
  assert.equal(filesDiffer([a, b], [a, b]), false)
  assert.equal(filesDiffer([], []), false)
  assert.equal(filesDiffer([a], [a, b]), true)
  assert.equal(filesDiffer([a, b], [a]), true)
  assert.equal(filesDiffer([b], [a]), true)
})
