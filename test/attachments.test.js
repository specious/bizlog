import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  displayName,
  kindOf,
  previewModeOf,
  badgeLabel,
  formatBytes,
  sameFile,
  extensionOf,
  driveRefFromUrl,
  canShowAsImage,
  limitFromEnv,
  MAX_FILE_BYTES,
  MAX_FILES_PER_ENTRY,
} from '../src/lib/attachments.js'

const file = (name, type = '', size = 1) => new File([new Uint8Array(size)], name, { type })

test('kind: the MIME type wins, then the extension, else "other"', () => {
  assert.equal(kindOf(file('a.bin', 'image/png')), 'image')
  assert.equal(kindOf(file('invoice', 'application/pdf')), 'pdf')
  assert.equal(kindOf(file('Invoice.PDF')), 'pdf', 'extension match is case-insensitive')
  assert.equal(kindOf(file('quote.docx')), 'doc')
  assert.equal(kindOf(file('ledger.xlsx')), 'sheet')
  assert.equal(kindOf(file('export.csv', 'text/csv')), 'sheet')
  assert.equal(kindOf(file('deck.pptx')), 'slides')
  assert.equal(kindOf(file('notes.txt', 'text/plain')), 'text')
  assert.equal(kindOf(file('readme', 'text/x-whatever')), 'text')
  assert.equal(kindOf(file('bundle.zip')), 'archive')
  assert.equal(kindOf(file('mystery.xyz')), 'other')
})

test('kind: a HEIC photo with no MIME type (common off a phone) is still an image', () => {
  assert.equal(kindOf(file('IMG_0001.HEIC')), 'image')
})

test('preview mode: only what the viewer can actually render', () => {
  assert.equal(previewModeOf(file('a.jpg', 'image/jpeg')), 'image')
  assert.equal(previewModeOf(file('a.pdf', 'application/pdf')), 'pdf')
  assert.equal(previewModeOf(file('a.csv', 'text/csv')), 'text')
  assert.equal(previewModeOf(file('a.log')), 'text')
  assert.equal(previewModeOf(file('a.docx')), 'none')
  assert.equal(previewModeOf(file('a.xlsx')), 'none')
})

test('canShowAsImage: browser-decodable formats only', () => {
  assert.equal(canShowAsImage(file('a.jpg', 'image/jpeg')), true)
  assert.equal(canShowAsImage(file('a.tiff', 'image/tiff')), false)
  assert.equal(canShowAsImage(file('a.pdf', 'application/pdf')), false)
})

test('badge label: the extension, upper-cased, else the kind name', () => {
  assert.equal(badgeLabel(file('quote.docx')), 'DOCX')
  assert.equal(badgeLabel(file('README', 'text/plain')), 'Text')
})

test('extension: last dot only, nothing for dotfiles-without-name or no dot', () => {
  assert.equal(extensionOf('a.b.PNG'), 'png')
  assert.equal(extensionOf('noext'), '')
  assert.equal(extensionOf(''), '')
})

test('formatBytes', () => {
  assert.equal(formatBytes(900), '900 B')
  assert.equal(formatBytes(2048), '2 KB')
  assert.equal(formatBytes(1.5 * 1024 * 1024), '1.5 MB')
  assert.equal(formatBytes(25 * 1024 * 1024), '25 MB')
})

test('sameFile compares name, size and modified time', () => {
  const a = { name: 'a.pdf', size: 10, lastModified: 1 }
  assert.equal(sameFile(a, { ...a }), true)
  assert.equal(sameFile(a, { ...a, size: 11 }), false)
  assert.equal(sameFile(a, { ...a, lastModified: 2 }), false)
})

test('driveRefFromUrl: file and folder links, and everything else is null', () => {
  assert.deepEqual(driveRefFromUrl('https://drive.google.com/file/d/1AbC_-x9/view?usp=drivesdk'), {
    kind: 'file',
    id: '1AbC_-x9',
  })
  assert.deepEqual(driveRefFromUrl('https://drive.google.com/drive/folders/1FoLd_er-2'), {
    kind: 'folder',
    id: '1FoLd_er-2',
  })
  assert.deepEqual(driveRefFromUrl('https://drive.google.com/open?id=1Old-Style'), {
    kind: 'file',
    id: '1Old-Style',
  })
  assert.equal(driveRefFromUrl('https://example.com/receipt.pdf'), null)
  assert.equal(driveRefFromUrl(''), null)
  assert.equal(driveRefFromUrl(null), null)
})

test('limits: a build-time value is used if it is a positive whole number, else the default', () => {
  assert.equal(limitFromEnv('40', 10), 40)
  assert.equal(limitFromEnv(' 7 ', 10), 7)
  assert.equal(limitFromEnv(undefined, 10), 10)
  assert.equal(limitFromEnv('', 10), 10)
  assert.equal(limitFromEnv('0', 10), 10, 'zero would mean "attach nothing" — treated as unset')
  assert.equal(limitFromEnv('-3', 10), 10)
  assert.equal(limitFromEnv('lots', 10), 10)
})

test('limits: defaults apply when nothing is configured (no import.meta.env under Node)', () => {
  assert.equal(MAX_FILES_PER_ENTRY, 10)
  assert.equal(MAX_FILE_BYTES, 25 * 1024 * 1024)
})

test('files the app named in Drive show as "Attachment n" in captions', () => {
  assert.equal(displayName('2026-11-09 Hardware store [3b86725b] (2).png'), 'Attachment 2.png')
  assert.equal(
    displayName('2026-11-09 Home office to Henderson site [3b86725b].pdf'),
    'Attachment.pdf',
  )
  assert.equal(displayName('2026-11-09 Acme [Pty] Ltd [3b86725b] (1).jpg'), 'Attachment 1.jpg')
})

test('any other file name is left alone', () => {
  assert.equal(displayName('IMG_2041.jpg'), 'IMG_2041.jpg')
  assert.equal(displayName('2026-11-09 invoice.pdf'), '2026-11-09 invoice.pdf')
  assert.equal(displayName(''), '')
})
