//
// Brings src/lib/mileage-rate.js up to date with the IRS's published rates.
//
//   node scripts/update-mileage-rates.js           rewrite the table if it changed
//   node scripts/update-mileage-rates.js --check   change nothing; exit 1 if it's out of date
//
// This runs at build time, not in the app: the IRS site sends no CORS headers,
// so a browser can't read it, and Bizlog has no server to do it for them. A
// scheduled workflow (.github/workflows/mileage-rates.yml) runs it and opens a
// pull request when the rate changes, so the rate is reviewed by a person
// before it ships.
//
import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseIrsMileageRates, renderRateTable, replaceRateTable } from './irs-mileage.js'

const PAGE = 'https://www.irs.gov/tax-professionals/standard-mileage-rates'
const TARGET = fileURLToPath(new URL('../src/lib/mileage-rate.js', import.meta.url))

const res = await fetch(PAGE, { headers: { 'User-Agent': 'bizlog-rate-check' } })
if (!res.ok) {
  console.error(`The IRS page answered ${res.status}`)
  process.exit(2)
}
const rows = parseIrsMileageRates(await res.text())

const current = await readFile(TARGET, 'utf8')
const next = replaceRateTable(current, rows)
if (next === current) {
  console.log(`Up to date (latest: ${rows.at(-1).from} → $${rows.at(-1).rate}/mi)`)
  process.exit(0)
}

console.log('The IRS table differs from src/lib/mileage-rate.js:\n')
console.log(renderRateTable(rows))
if (process.argv.includes('--check')) process.exit(1)
await writeFile(TARGET, next)
console.log('\nWrote src/lib/mileage-rate.js — run `pnpm format` and review the diff.')
