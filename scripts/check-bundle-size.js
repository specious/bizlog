import { readFileSync } from 'node:fs'
import process from 'node:process'
import { gzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

//
// Fails if what the home screen has to download before it appears has grown
// past a budget, so "lean" stays something the build checks rather than a
// claim that quietly stops being true. Run after `pnpm build`.
//
// "What it has to download" is the page's own script and the files it
// preloads (index.html lists them), gzipped the way a host serves them. The
// screens opened later, and the PDF libraries, aren't counted — they arrive
// when asked for.
//
const BUDGET_KB = 100

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const html = readFileSync(join(dist, 'index.html'), 'utf8')

const files = [
  ...html.matchAll(/<script[^>]*type="module"[^>]*src="[^"]*?(assets\/[^"]+)"/g),
  ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="[^"]*?(assets\/[^"]+)"/g),
].map((m) => m[1])

if (files.length === 0) {
  console.error('No scripts found in dist/index.html — run `pnpm build` first.')
  process.exit(1)
}

let total = 0
for (const file of files) {
  const size = gzipSync(readFileSync(join(dist, file))).length
  total += size
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${file}`)
}
console.log(
  `${(total / 1024).toFixed(1).padStart(7)} KB  first load, gzipped (budget ${BUDGET_KB} KB)`,
)

if (total > BUDGET_KB * 1024) {
  console.error(
    `\nThe first load is over its ${BUDGET_KB} KB budget. Load the new code on demand (see lazyScreen in src/components/LazyScreen.jsx) or, if it truly belongs up front, raise BUDGET_KB in scripts/check-bundle-size.js and the README's claim with it.`,
  )
  process.exit(1)
}
