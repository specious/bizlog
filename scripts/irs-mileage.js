//
// Reads the IRS's standard-mileage-rate page into the rows mileage-rate.js
// keeps. Pure (text in, rows out) so it can be tested against a saved copy of
// the page; the fetching and file-rewriting are in update-mileage-rates.js.
//
// The page has a table of every period's business rate, in cents per mile:
//   2026 (July 1 – Dec. 31) | 76
//   2026 (Jan. 1 – June 30) | 72.5
//   2025                    | 70
//   7/1/2022-12/31/2022     | 62.5
// A row is read as the date its rate took effect and the rate in dollars.
//

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const pad = (n) => String(n).padStart(2, '0')
const iso = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`

function stripTags(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

// The date a period's rate took effect, or null for a label this doesn't know.
export function periodStart(label) {
  // "2026 (July 1 – Dec. 31)" — a year, then the part of it the rate covers.
  const partial = /^(\d{4})\s*\(\s*([A-Za-z]+)\.?\s*(\d{1,2})\s*[–-]/.exec(label)
  if (partial) {
    const month = MONTHS.indexOf(partial[2].slice(0, 3).toLowerCase()) + 1
    return month ? iso(partial[1], month, Number(partial[3])) : null
  }
  // "7/1/2022-12/31/2022"
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*[–-]/.exec(label)
  if (slashed) return iso(slashed[3], Number(slashed[1]), Number(slashed[2]))
  // "2025", or "2018 TCJA" — the whole year.
  const whole = /^(\d{4})(?:\s|$)/.exec(label)
  return whole ? iso(whole[1], 1, 1) : null
}

// [{ from: 'YYYY-MM-DD', rate }] oldest first, from `sinceYear` on. Throws if
// the page doesn't look like it has the table at all, rather than returning
// an empty list that would read as "nothing has changed".
export function parseIrsMileageRates(html, { sinceYear = 2020 } = {}) {
  const heading = html.search(/Mileage rates for all years/i)
  if (heading === -1) throw new Error('The IRS page has no "Mileage rates for all years" table')
  const table = /<table[\s\S]*?<\/table>/i.exec(html.slice(heading))
  if (!table) throw new Error('The IRS page has no mileage table after its heading')

  const rows = []
  for (const row of table[0].match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (row.match(/<td[\s\S]*?<\/td>/gi) ?? []).map(stripTags)
    if (cells.length < 2) continue
    const from = periodStart(cells[0])
    const cents = Number(cells[1])
    if (!from || !Number.isFinite(cents) || cents <= 0) continue
    rows.push({ from, rate: Number((cents / 100).toFixed(4)) })
  }

  const wanted = rows
    .filter((r) => Number(r.from.slice(0, 4)) >= sinceYear)
    .sort((a, b) => a.from.localeCompare(b.from))
  if (wanted.length === 0) throw new Error('The IRS mileage table had no rows this app can read')

  // A page redesign that shifts columns would otherwise quietly publish
  // nonsense as the IRS rate.
  for (const { from, rate } of wanted) {
    if (rate < 0.3 || rate > 1.5) throw new Error(`Implausible rate ${rate} for ${from}`)
  }
  for (let i = 1; i < wanted.length; i++) {
    if (wanted[i].from === wanted[i - 1].from)
      throw new Error(`Two rates start on ${wanted[i].from}`)
  }
  return wanted
}

export const TABLE_START = '// BEGIN RATE_TABLE — rewritten by scripts/update-mileage-rates.js'
export const TABLE_END = '// END RATE_TABLE'

export function renderRateTable(rows) {
  const lines = rows.map((r) => `  { from: '${r.from}', rate: ${r.rate} },`)
  return [TABLE_START, 'const RATE_TABLE = [', ...lines, ']', TABLE_END].join('\n')
}

// `source` with its table block swapped for `rows`'. Throws if the markers
// aren't there, so a hand edit that removed them is noticed, not papered over.
export function replaceRateTable(source, rows) {
  const start = source.indexOf(TABLE_START)
  const end = source.indexOf(TABLE_END)
  if (start === -1 || end === -1 || end < start) {
    throw new Error('mileage-rate.js has lost its BEGIN/END RATE_TABLE markers')
  }
  return source.slice(0, start) + renderRateTable(rows) + source.slice(end + TABLE_END.length)
}
