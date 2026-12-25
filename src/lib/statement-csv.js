//
// Reading a card or bank statement exported as CSV. Banks agree on almost
// nothing about the file: the delimiter, whether there's a header (or a few
// lines of preamble before it), the order and names of the columns, how a date
// is written, and above all which sign means money going out (a checking
// account shows spending as negative, an Amex export as positive). So this
// guesses all of it from the file's own content, says what it guessed, and
// takes the person's correction for each guess (see `overrides`).
//
// It reads and reports; it never decides what is business. Pure, so it's tested.
//

export const MAX_STATEMENT_BYTES = 5 * 1024 * 1024
export const MAX_STATEMENT_LINES = 5000

// --- CSV itself -----------------------------------------------------------------

const DELIMITERS = [',', ';', '\t']

//
// The delimiter that splits the first few lines into the same number of pieces
// most consistently, ignoring any inside quotes. A comma unless something else
// clearly does better.
//
export function detectDelimiter(text) {
  const lines = String(text ?? '')
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim() !== '')
    .slice(0, 12)
  let best = ','
  let bestScore = 0
  for (const delimiter of DELIMITERS) {
    const counts = lines.map((line) => {
      let inQuotes = false
      let n = 0
      for (const ch of line) {
        if (ch === '"') inQuotes = !inQuotes
        else if (ch === delimiter && !inQuotes) n++
      }
      return n
    })
    const tally = new Map()
    for (const c of counts) if (c > 0) tally.set(c, (tally.get(c) || 0) + 1)
    let score = 0
    for (const [perLine, lineCount] of tally) score = Math.max(score, perLine * lineCount)
    if (score > bestScore) {
      best = delimiter
      bestScore = score
    }
  }
  return best
}

//
// Rows of cells, each with the 1-based line of the file it started on (what a
// person would find by opening the file), for any delimiter, with "quoted, cells",
// "" for a quote inside one, and line breaks inside a quoted cell. Rows with
// nothing in them are dropped.
//
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  let src = String(text ?? '')
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1)
  const rows = []
  let cells = []
  let cell = ''
  let inQuotes = false
  let line = 1
  let rowLine = 1

  const endCell = () => {
    cells.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (cells.some((c) => c.trim() !== '')) rows.push({ cells, line: rowLine })
    cells = []
  }

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        if (ch === '\n') line++
        cell += ch
      }
    } else if (ch === '"' && cell === '') {
      inQuotes = true
    } else if (ch === delimiter) {
      endCell()
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      endRow()
      line++
      rowLine = line
    } else {
      cell += ch
    }
  }
  if (cell !== '' || cells.length > 0) endRow()
  return rows
}

// --- amounts and dates ----------------------------------------------------------

//
// A money cell in whole cents, signed, or null if it isn't one: "$1,234.56",
// "-12.00", "(12.00)" (an accountant's negative), "12.00-", "+5". Done on the
// text, not through floating point, so $0.29 is 29 cents and not 28.999….
//
export function parseAmount(text) {
  let s = String(text ?? '').trim()
  if (s === '') return null
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  s = s.replace(/\s|USD|\$|€|£/gi, '')
  if (s.endsWith('-')) {
    negative = !negative
    s = s.slice(0, -1)
  }
  if (s.startsWith('-')) {
    negative = !negative
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)) return null
  const [whole, fraction = ''] = s.replace(/,/g, '').split('.')
  let cents = Number(whole || '0') * 100 + Number(`${fraction}00`.slice(0, 2))
  if (fraction.length > 2 && Number(fraction[2]) >= 5) cents += 1
  return negative ? -cents : cents
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const pad = (n) => String(n).padStart(2, '0')

function validIso(year, month, day) {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null
  const at = new Date(Date.UTC(year, month - 1, day))
  if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`
}

const fullYear = (y) => (y < 100 ? 2000 + y : y)

//
// Which order the numbers of a slashed or dashed date go in, from a column's
// worth of them: year first if any starts with four digits; day first if any
// first number is past 12; month first otherwise — which is also the answer for
// a file where nothing settles it, since this is a US app.
//
export function detectDateOrder(samples) {
  let dmy = false
  for (const raw of samples) {
    const s = String(raw ?? '').trim()
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s)) return 'ymd'
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(s)
    if (m && Number(m[1]) > 12) dmy = true
  }
  return dmy ? 'dmy' : 'mdy'
}

//
// A date cell as YYYY-MM-DD, or null: "2026-03-04", "2026-03-04T10:00:00Z",
// "3/4/2026", "03/04/26", "04.03.2026" (with order 'dmy'), "Mar 4, 2026",
// "4 March 2026". A date that doesn't exist ("2/30/2026") is null, not a
// quiet March 2.
//
export function parseDate(text, order = 'mdy') {
  const s = String(text ?? '').trim()
  if (s === '') return null

  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(s)
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]))

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:$|[T\s])/.exec(s)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    return order === 'dmy'
      ? validIso(fullYear(Number(m[3])), b, a)
      : validIso(fullYear(Number(m[3])), a, b)
  }

  const month = (name) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s)
  if (m && month(m[1]) > 0) return validIso(Number(m[3]), month(m[1]), Number(m[2]))
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s)
  if (m && month(m[2]) > 0) return validIso(Number(m[3]), month(m[2]), Number(m[1]))
  return null
}

// --- columns ----------------------------------------------------------------------

const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// Header names for each role, most wanted first: the first pattern that any
// header matches decides, so "Transaction Date" beats "Post Date".
const ROLE_PATTERNS = {
  date: [
    /^(transaction|trans|purchase)\s+date$/,
    /^date$/,
    /^date\s?time$/,
    /^(posted|posting|post)\s+date$/,
    /\bdate\b/,
  ],
  description: [
    /^description$/,
    /^(payee|merchant|name)$/,
    /^(transaction\s+)?(description|details?)$/,
    /^(narrative|memo)$/,
    /description|payee|merchant|details?|memo|narrative/,
  ],
  amount: [/^amount$/, /^(transaction\s+)?amount/, /^gross$/, /amount/],
  debit: [/^(debit|debits|withdrawals?|paid out|money out|amount debited)$/, /debit|withdrawal/],
  credit: [/^(credit|credits|deposits?|paid in|money in|amount credited)$/, /credit|deposit/],
}

const NOT_AN_AMOUNT = /balance|running|available/

function findColumn(headers, role) {
  for (const pattern of ROLE_PATTERNS[role]) {
    const index = headers.findIndex(
      (h) => pattern.test(h) && !(role !== 'description' && NOT_AN_AMOUNT.test(h)),
    )
    if (index !== -1) return index
  }
  return -1
}

// The first of the opening rows that looks like a header: it names a date and
// an amount (or a debit or credit). Banks often put a few lines of account
// details above it. -1 if none does.
function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const headers = rows[i].cells.map(norm)
    if (headers.length < 3) continue
    const hasDate = findColumn(headers, 'date') !== -1
    const hasMoney = ['amount', 'debit', 'credit'].some((role) => findColumn(headers, role) !== -1)
    if (hasDate && hasMoney) return i
  }
  return -1
}

// Without a header: the column that is mostly dates, the first that is mostly
// money after it, and the wordiest of the rest.
function guessColumns(rows) {
  const sample = rows.slice(0, 40)
  const width = Math.max(0, ...sample.map((r) => r.cells.length))
  const share = (test) =>
    Array.from({ length: width }, (_, c) => {
      const filled = sample.filter((r) => String(r.cells[c] ?? '').trim() !== '')
      return filled.length === 0 ? 0 : filled.filter((r) => test(r.cells[c])).length / filled.length
    })
  const order = detectDateOrder(sample.map((r) => r.cells.join(' ')))
  const dates = share((v) => parseDate(v, order) !== null)
  const money = share((v) => parseAmount(v) !== null && /[.,()-]|\d/.test(String(v)))
  const date = dates.findIndex((s) => s >= 0.8)
  const amount = money.findIndex((s, c) => c !== date && s >= 0.8)
  let description = -1
  let longest = 0
  for (let c = 0; c < width; c++) {
    if (c === date || c === amount) continue
    const avg =
      sample.reduce((n, r) => n + String(r.cells[c] ?? '').trim().length, 0) / sample.length
    if (money[c] < 0.5 && dates[c] < 0.5 && avg > longest) {
      longest = avg
      description = c
    }
  }
  return { date, description, amount, debit: -1, credit: -1 }
}

// --- which sign is spending -----------------------------------------------------
//
// With one signed amount column, banks disagree on which sign is money going out.
// The file often says, and is believed in this order: a column marking each row
// debit or credit, wording that can only be money coming in, and a running
// balance, whose arithmetic settles it. Only without any of those is the
// commoner sign taken for spending, which is right for a card or a spending
// account and backwards for one that's mostly paid into.
//

const signOf = (value) => (value < 0 ? 'negative' : 'positive')
const opposite = (sign) => (sign === 'negative' ? 'positive' : 'negative')

// The sign these votes are for, when they're near enough of one mind.
function agreed(votes) {
  const share = votes.filter((v) => v === 'negative').length / votes.length
  if (share >= 0.8) return 'negative'
  if (share <= 0.2) return 'positive'
  return null
}

const TYPE_HEADER = /^(type|details|transaction type|dr cr|debit credit|credit debit)$/
const OUT_TYPE = /\b(debit|withdrawal|dr)\b/
const IN_TYPE = /\b(credit|deposit|cr)\b/

function byTypeColumn(rows, headers, columns) {
  const marked = headers.flatMap((header, i) => (TYPE_HEADER.test(norm(header)) ? [i] : []))
  const votes = []
  for (const row of rows) {
    const value = parseAmount(row.cells[columns.amount])
    if (!value) continue
    for (const i of marked) {
      const type = norm(row.cells[i])
      // "Credit card payment" says nothing about which way the money went.
      if (type.includes('credit card')) continue
      if (OUT_TYPE.test(type)) votes.push(signOf(value))
      else if (IN_TYPE.test(type)) votes.push(opposite(signOf(value)))
    }
  }
  return agreed(votes)
}

// Words a statement uses only for money arriving: a deposit, a platform's payout,
// or a card being paid off.
const MONEY_IN =
  /\b(direct dep(osit)?|(mobile|atm|cash|check) deposit|payout|payment thank you|thank you for your payment)\b/

function byWording(rows, columns) {
  if (columns.description === -1) return null
  const votes = []
  for (const row of rows) {
    const value = parseAmount(row.cells[columns.amount])
    if (value && MONEY_IN.test(norm(row.cells[columns.description]))) {
      votes.push(opposite(signOf(value)))
    }
  }
  return agreed(votes)
}

// Where each row's balance is the last one plus or minus its amount. A bank lists
// rows oldest or newest first, which the dates tell.
function byRunningBalance(rows, headers, columns, dateOrder) {
  const at = headers.findIndex((header) => /balance|running/.test(norm(header)))
  if (at === -1) return null
  const points = rows.map((row) => ({
    date: parseDate(row.cells[columns.date], dateOrder),
    amount: parseAmount(row.cells[columns.amount]),
    balance: parseAmount(row.cells[at]),
  }))
  const dated = points.filter((p) => p.date)
  if (dated.length > 0 && dated[0].date > dated[dated.length - 1].date) points.reverse()
  const votes = []
  let pairs = 0
  for (let i = 1; i < points.length; i++) {
    const { amount, balance } = points[i]
    const before = points[i - 1].balance
    if (!amount || balance === null || before === null) continue
    pairs++
    if (Math.abs(balance - before) !== Math.abs(amount)) continue
    // The balance moved with the amount's sign: spending is what takes it down.
    votes.push(balance - before === amount ? 'negative' : 'positive')
  }
  // A chance match or two in a column that isn't really a balance proves nothing.
  return votes.length * 2 >= pairs ? agreed(votes) : null
}

function byCount(rows, columns) {
  const signed = rows.map((r) => parseAmount(r.cells[columns.amount])).filter(Boolean)
  const positives = signed.filter((v) => v > 0).length
  return positives > signed.length - positives ? 'positive' : 'negative'
}

const guessSpending = (rows, headers, columns, dateOrder) =>
  byTypeColumn(rows, headers, columns) ??
  byWording(rows, columns) ??
  byRunningBalance(rows, headers, columns, dateOrder) ??
  byCount(rows, columns)

//
// Reads a statement's text into its lines.
//
// `overrides` is what the person corrected: { columns: { date, description,
// amount, debit, credit } (indexes, -1 for none), spendingIs: 'negative' |
// 'positive', dateOrder: 'mdy' | 'dmy' | 'ymd' }.
//
// Returns { ok, problem, headers, columns, dateOrder, spendingIs, lines,
// unreadable, delimiter }. Each line is { line, date, description, cents
// (always positive), direction: 'out' (money you spent) or 'in' (a deposit, a
// refund, a payment received) }. `unreadable` counts rows that had no usable date
// or amount (a totals line, a pending charge), which are left out and said so.
//
export function readStatement(text, overrides = {}) {
  const delimiter = detectDelimiter(text)
  const rows = parseCsv(text, delimiter)
  const empty = (problem) => ({
    ok: false,
    problem,
    headers: [],
    columns: { date: -1, description: -1, amount: -1, debit: -1, credit: -1 },
    dateOrder: 'mdy',
    spendingIs: 'negative',
    lines: [],
    unreadable: 0,
    delimiter,
  })
  if (rows.length === 0) return empty('The file has nothing in it.')

  const headerRow = findHeaderRow(rows)
  const hasHeader = headerRow !== -1
  const dataRows = rows.slice(hasHeader ? headerRow + 1 : 0)
  const width = Math.max(...rows.map((r) => r.cells.length))
  const headers = hasHeader
    ? rows[headerRow].cells.map((h) => h.trim())
    : Array.from({ length: width }, (_, i) => `Column ${i + 1}`)

  let columns
  if (hasHeader) {
    const named = headers.map(norm)
    const amount = findColumn(named, 'amount')
    columns = {
      date: findColumn(named, 'date'),
      description: findColumn(named, 'description'),
      amount,
      // A separate debit and credit are used only when there's no single amount.
      debit: amount === -1 ? findColumn(named, 'debit') : -1,
      credit: amount === -1 ? findColumn(named, 'credit') : -1,
    }
  } else {
    columns = guessColumns(dataRows)
  }
  columns = { ...columns, ...overrides.columns }

  const hasMoney = columns.amount !== -1 || columns.debit !== -1 || columns.credit !== -1
  if (columns.date === -1 || !hasMoney) {
    return {
      ...empty(
        columns.date === -1
          ? 'Bizlog couldn’t tell which column holds the date.'
          : 'Bizlog couldn’t tell which column holds the amount.',
      ),
      headers,
      columns,
    }
  }

  const dateOrder =
    overrides.dateOrder ?? detectDateOrder(dataRows.map((r) => r.cells[columns.date]))

  const spendingIs =
    overrides.spendingIs ??
    (columns.amount === -1 ? 'negative' : guessSpending(dataRows, headers, columns, dateOrder))

  const lines = []
  let unreadable = 0
  for (const row of dataRows) {
    const date = parseDate(row.cells[columns.date], dateOrder)
    let cents = null
    let direction = null
    if (columns.amount !== -1) {
      const value = parseAmount(row.cells[columns.amount])
      if (value !== null && value !== 0) {
        cents = Math.abs(value)
        const spending = spendingIs === 'negative' ? value < 0 : value > 0
        direction = spending ? 'out' : 'in'
      }
    } else {
      const out = columns.debit !== -1 ? parseAmount(row.cells[columns.debit]) : null
      const into = columns.credit !== -1 ? parseAmount(row.cells[columns.credit]) : null
      if (out !== null && out !== 0) {
        cents = Math.abs(out)
        direction = 'out'
      } else if (into !== null && into !== 0) {
        cents = Math.abs(into)
        direction = 'in'
      }
    }
    if (date === null || cents === null) {
      unreadable++
      continue
    }
    const description =
      columns.description === -1 ? '' : String(row.cells[columns.description] ?? '')
    lines.push({
      line: row.line,
      date,
      description: description.replace(/\s+/g, ' ').trim(),
      cents,
      direction,
    })
  }

  if (lines.length === 0) {
    return {
      ...empty('Bizlog found no lines with both a date and an amount.'),
      headers,
      columns,
      dateOrder,
      spendingIs,
      unreadable,
    }
  }
  if (lines.length > MAX_STATEMENT_LINES) {
    return {
      ...empty(
        `That’s ${lines.length.toLocaleString('en-US')} lines, more than Bizlog reads at once (${MAX_STATEMENT_LINES.toLocaleString('en-US')}). Export a shorter date range.`,
      ),
      headers,
      columns,
    }
  }

  lines.sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)
  return {
    ok: true,
    problem: null,
    headers,
    columns,
    dateOrder,
    spendingIs: columns.amount === -1 ? 'separate' : spendingIs,
    lines,
    unreadable,
    delimiter,
  }
}

//
// A statement's description as a name to put in a form: the processors' prefixes
// ("SQ *", "TST*", "PAYPAL *") dropped, and a description the bank wrote in
// capitals ("HOME DEPOT #4412") set in ordinary case. Anything that has any
// lowercase in it is left exactly as the bank wrote it.
//
export function vendorFromDescription(description) {
  let s = String(description ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  s = s.replace(/^(SQ|TST|PP|PAYPAL)\s*\*\s*/i, '')
  if (s !== '' && s === s.toUpperCase() && /[A-Z]/.test(s)) {
    s = s
      .toLowerCase()
      .replace(/(^|[\s\-/(])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
  }
  return s
}
