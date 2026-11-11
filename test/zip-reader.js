import assert from 'node:assert/strict'
import { crc32 } from '../src/lib/zip.js'

// Reads an archive the way an unzipper would: the end record, the central
// directory, then each file's bytes at its offset, checking every checksum.
export async function readZip(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const end = bytes.length - 22
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end of central directory')
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  const files = []
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(p, true), 0x02014b50)
    const crc = view.getUint32(p + 16, true)
    const size = view.getUint32(p + 24, true)
    const nameLen = view.getUint16(p + 28, true)
    const offset = view.getUint32(p + 42, true)
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nameLen))
    assert.equal(view.getUint32(offset, true), 0x04034b50, 'local header')
    const start =
      offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true)
    const data = bytes.slice(start, start + size)
    assert.equal(crc32(data), crc, `checksum of ${name}`)
    files.push({ name, data, text: new TextDecoder().decode(data) })
    p += 46 + nameLen
  }
  return files
}
