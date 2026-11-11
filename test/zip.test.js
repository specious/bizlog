import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ZipWriter, crc32, zipPath } from '../src/lib/zip.js'
import { readZip } from './zip-reader.js'

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array()), 0)
})

test('an archive reads back with every file intact, names in UTF-8, in order', async () => {
  const zip = new ZipWriter()
  await zip.add('2026/Expenses/a.txt', 'hello')
  await zip.add('2026/Expenses/Café ☕.bin', new Blob([new Uint8Array([0, 1, 2, 255])]))
  await zip.add('index.csv', '')
  const files = await readZip(zip.finish())
  assert.deepEqual(
    files.map((f) => f.name),
    ['2026/Expenses/a.txt', '2026/Expenses/Café ☕.bin', 'index.csv'],
  )
  assert.equal(new TextDecoder().decode(files[0].data), 'hello')
  assert.deepEqual([...files[1].data], [0, 1, 2, 255])
  assert.equal(files[2].data.length, 0)
})

test('a repeated name gets a number rather than replacing the first', async () => {
  const zip = new ZipWriter()
  assert.equal(await zip.add('r/a.jpg', 'one'), 'r/a.jpg')
  assert.equal(
    await zip.add('r/A.jpg', 'two'),
    'r/A (2).jpg',
    'case-insensitive, as most disks are',
  )
  assert.equal(await zip.add('r/a.jpg', 'three'), 'r/a (3).jpg')
  assert.equal(await zip.add('plain', 'x'), 'plain')
  assert.equal(await zip.add('plain', 'y'), 'plain (2)')
  assert.equal((await readZip(zip.finish())).length, 5)
})

test('paths cannot climb out of the folder they are extracted to', () => {
  assert.equal(zipPath('../../etc/passwd'), 'etc/passwd')
  assert.equal(zipPath('/abs/path.txt'), 'abs/path.txt')
  assert.equal(zipPath('a/./b//c.txt'), 'a/b/c.txt')
  assert.equal(zipPath('a\\b:c*.txt'), 'a b c .txt')
  assert.equal(zipPath('..'), '')
})
