//
// A minimal ZIP writer — stored, not compressed. Receipts are photos and PDFs,
// already compressed, so deflating them would cost time and gain nothing; and
// not compressing keeps this a few dozen lines instead of a dependency.
//
// Each file is read once (to checksum it) and its Blob is then kept as-is for
// the final archive, so building one holds at most one file's bytes in
// memory beyond what the browser keeps for the Blobs themselves. No ZIP64:
// callers keep an archive far under 4 GB and 65,535 files (see receipt-bundle).
//

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// MS-DOS date and time, which is what ZIP stores. Local time, two-second steps;
// years before 1980 can't be expressed.
function dosStamp(date) {
  const year = Math.max(date.getFullYear(), 1980)
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

const encoder = new TextEncoder()

// A path that can't climb out of where it's extracted to or be read as
// absolute, with the separators ZIP wants. Each segment is cleaned on its own.
export function zipPath(path) {
  return String(path)
    .split('/')
    .map((segment) =>
      segment
        // eslint-disable-next-line no-control-regex -- control characters are the point
        .replace(/[\\:*?"<>|\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/')
}

export const MAX_ZIP_FILES = 60000

export class ZipWriter {
  #parts = []
  #central = []
  #offset = 0
  #names = new Set()

  get count() {
    return this.#central.length
  }

  // A name not already in the archive: a second "a.jpg" becomes "a (2).jpg".
  #unique(path) {
    if (!this.#names.has(path.toLowerCase())) return path
    const dot = path.lastIndexOf('.')
    const slash = path.lastIndexOf('/')
    const [stem, ext] = dot > slash ? [path.slice(0, dot), path.slice(dot)] : [path, '']
    for (let n = 2; ; n++) {
      const candidate = `${stem} (${n})${ext}`
      if (!this.#names.has(candidate.toLowerCase())) return candidate
    }
  }

  // Adds a file. `data` is a Blob or a string. Returns the path it was given.
  async add(path, data, modified = new Date()) {
    if (this.count >= MAX_ZIP_FILES) throw new Error('Too many files for one archive')
    const clean = this.#unique(zipPath(path) || 'file')
    this.#names.add(clean.toLowerCase())
    const blob = typeof data === 'string' ? new Blob([data]) : data
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const name = encoder.encode(clean)
    const crc = crc32(bytes)
    const { time, date } = dosStamp(modified)

    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true) // version needed
    header.setUint16(6, 0x0800, true) // flags: the name is UTF-8
    header.setUint16(8, 0, true) // method: stored
    header.setUint16(10, time, true)
    header.setUint16(12, date, true)
    header.setUint32(14, crc, true)
    header.setUint32(18, bytes.length, true)
    header.setUint32(22, bytes.length, true)
    header.setUint16(26, name.length, true)
    header.setUint16(28, 0, true)

    this.#central.push({ name, crc, size: bytes.length, time, date, offset: this.#offset })
    this.#parts.push(header.buffer, name, blob)
    this.#offset += 30 + name.length + bytes.length
    return clean
  }

  finish() {
    const centralStart = this.#offset
    let centralSize = 0
    for (const f of this.#central) {
      const h = new DataView(new ArrayBuffer(46))
      h.setUint32(0, 0x02014b50, true)
      h.setUint16(4, 20, true) // made by
      h.setUint16(6, 20, true) // needed
      h.setUint16(8, 0x0800, true)
      h.setUint16(10, 0, true)
      h.setUint16(12, f.time, true)
      h.setUint16(14, f.date, true)
      h.setUint32(16, f.crc, true)
      h.setUint32(20, f.size, true)
      h.setUint32(24, f.size, true)
      h.setUint16(28, f.name.length, true)
      h.setUint32(42, f.offset, true)
      this.#parts.push(h.buffer, f.name)
      centralSize += 46 + f.name.length
    }
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, this.#central.length, true)
    end.setUint16(10, this.#central.length, true)
    end.setUint32(12, centralSize, true)
    end.setUint32(16, centralStart, true)
    this.#parts.push(end.buffer)
    return new Blob(this.#parts, { type: 'application/zip' })
  }
}
