import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as sheetApi from '../src/lib/google-api.js'
import * as recordHeaders from '../src/lib/record-headers.js'

//
// The documentation says things the code has to keep true, and nothing else
// notices when it stops: a link to a heading that was renamed, a file the README
// describes that was deleted, a file the architecture tree has never heard of, a
// Sheet column added in code and not in the schema tables. All of those had
// drifted when this was written, so they're checked here, against the real files.
//
const root = new URL('../', import.meta.url).pathname
const read = (path) => readFileSync(join(root, path), 'utf8')
const DOCS = ['README.md', 'docs/irs-rules.md', 'docs/mobile-testing.md']

// Without fenced code, which has lines that look like headings and links.
const prose = (text) => text.replace(/```[\s\S]*?```/g, '')

// How GitHub turns a heading into the anchor a link can use.
const slug = (heading) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-')

function anchorsOf(text) {
  const seen = new Map()
  const anchors = new Set()
  for (const [, heading] of prose(text).matchAll(/^#{1,6}\s+(.*)$/gm)) {
    const base = slug(heading)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    anchors.add(n === 0 ? base : `${base}-${n}`)
  }
  // An explicit <a id="…"></a> is an anchor too.
  for (const [, id] of text.matchAll(/<a id="([^"]+)"/g)) anchors.add(id)
  return anchors
}

for (const doc of DOCS) {
  const text = read(doc)

  test(`${doc}: every link within the page goes to a heading that exists`, () => {
    const anchors = anchorsOf(text)
    const broken = [...prose(text).matchAll(/\]\(#([^)]+)\)/g)]
      .map((m) => m[1])
      .filter((a) => !anchors.has(a))
    assert.deepEqual([...new Set(broken)], [])
  })

  test(`${doc}: every file it links to or names exists`, () => {
    const dir = join(root, doc, '..')
    const missing = new Set()
    for (const [, target] of prose(text).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
      if (!existsSync(join(dir, target))) missing.add(target)
    }
    for (const [, path] of prose(text).matchAll(
      /`((?:src|scripts|docs|public|test|\.github)\/[\w./-]+)`/g,
    )) {
      if (!existsSync(join(root, path))) missing.add(path)
    }
    assert.deepEqual([...missing], [])
  })
}

test('the README’s contents lists every section, and only sections that exist', () => {
  const text = prose(read('README.md'))
  const anchors = anchorsOf(read('README.md'))
  const start = text.indexOf('## Contents')
  const block = text.slice(start, text.indexOf('\n---', start))
  const listed = [...block.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1])
  const sections = [...text.matchAll(/^## (.*)$/gm)]
    .map((m) => slug(m[1]))
    .filter((a) => a !== 'contents')
  assert.deepEqual(
    sections.filter((a) => !listed.includes(a)),
    [],
    'sections missing from the contents',
  )
  assert.deepEqual(
    listed.filter((a) => !anchors.has(a)),
    [],
    'contents entries with no section',
  )
})

test('the architecture tree describes every component and library file, and only those', () => {
  const text = read('README.md')
  const start = text.indexOf('```\nsrc/\n')
  const tree = text.slice(start, text.indexOf('```', start + 5))
  const listed = new Set(
    [...tree.matchAll(/[├└]─ ([\w./-]+\.(?:jsx?|css))/g)].map((m) => m[1].split('/').pop()),
  )
  const real = new Set()
  for (const dir of ['src', 'src/components', 'src/lib', 'src/styles']) {
    for (const name of readdirSync(join(root, dir))) if (/\.(jsx?|css)$/.test(name)) real.add(name)
  }
  assert.deepEqual([...real].filter((n) => !listed.has(n)).sort(), [], 'files not in the tree')
  assert.deepEqual([...listed].filter((n) => !real.has(n)).sort(), [], 'in the tree but not real')
})

test('the Sheet schema tables are the columns the code writes', () => {
  const text = read('README.md')
  const tables = [...text.matchAll(/^\| ([^\n]+) \|\n\| -[^\n]*\|$/gm)].map((m) =>
    m[1].split(' | ').map((cell) => cell.trim()),
  )
  const lists = {
    ...Object.fromEntries(Object.entries(sheetApi).filter(([k]) => /_HEADERS$/.test(k))),
    ...Object.fromEntries(Object.entries(recordHeaders).filter(([k]) => /_HEADERS$/.test(k))),
  }
  assert.ok(Object.keys(lists).length >= 8, 'found the header lists')
  for (const [name, headers] of Object.entries(lists)) {
    const documented = tables.some(
      (t) => t.length === headers.length && t.every((c, i) => c === headers[i]),
    )
    assert.ok(documented, `${name} is not in the README's Sheet schema as written in code`)
  }
})

test('every setting the build reads is explained in .env.example', () => {
  const used = new Set()
  const scan = (path) => {
    for (const [, name] of read(path).matchAll(/\b((?:VITE|BIZLOG)_[A-Z_]+)\b/g)) used.add(name)
  }
  scan('vite.config.js')
  for (const dir of ['src/lib', 'src/components', 'src', '.github/workflows']) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (entry.isFile() && /\.(jsx?|ya?ml)$/.test(entry.name)) scan(join(dir, entry.name))
    }
  }
  const example = read('.env.example')
  assert.deepEqual([...used].filter((name) => !example.includes(name)).sort(), [])
})
