import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  detectDateOrder,
  detectDelimiter,
  parseAmount,
  parseCsv,
  parseDate,
  readStatement,
  vendorFromDescription,
} from '../src/lib/statement-csv.js'

// --- CSV --------------------------------------------------------------------------

test('quoted cells keep their commas, quotes and line breaks, and rows keep their line number', () => {
  const rows = parseCsv('a,b,c\n"x, y","say ""hi""","two\nlines"\nlast,,\n')
  assert.deepEqual(
    rows.map((r) => r.cells),
    [
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'two\nlines'],
      ['last', '', ''],
    ],
  )
  assert.deepEqual(
    rows.map((r) => r.line),
    [1, 2, 4],
  )
})

test('Windows and old-Mac line endings, a byte-order mark and blank lines are all fine', () => {
  const rows = parseCsv('﻿a,b\r\n\r\n1,2\r3,4')
  assert.deepEqual(
    rows.map((r) => r.cells),
    [
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ],
  )
})

test('a file with no trailing newline still gives its last row', () => {
  assert.equal(parseCsv('a,b\n1,2').length, 2)
  assert.deepEqual(parseCsv(''), [])
})

test('semicolons and tabs are found, and commas inside quotes are not mistaken for delimiters', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';')
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t')
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',')
  assert.equal(detectDelimiter('"a;b",c\n"1;2",3'), ',')
  assert.equal(detectDelimiter('no delimiters at all'), ',')
})

// --- amounts and dates ------------------------------------------------------------

test('amounts come out as signed whole cents, however the bank wrote them', () => {
  assert.equal(parseAmount('12.34'), 1234)
  assert.equal(parseAmount('$1,234.56'), 123456)
  assert.equal(parseAmount('-12.00'), -1200)
  assert.equal(parseAmount('$-12.00'), -1200)
  assert.equal(parseAmount('-$12.00'), -1200)
  assert.equal(parseAmount('(12.00)'), -1200)
  assert.equal(parseAmount('12.00-'), -1200)
  assert.equal(parseAmount('+5'), 500)
  assert.equal(parseAmount('.99'), 99)
  assert.equal(parseAmount('0'), 0)
  assert.equal(parseAmount('12.5'), 1250)
  assert.equal(parseAmount(' 7 '), 700)
})

test('cents are not subject to floating-point error', () => {
  assert.equal(parseAmount('0.29'), 29)
  assert.equal(parseAmount('1.15'), 115)
  assert.equal(parseAmount('19.99'), 1999)
  assert.equal(parseAmount('0.285'), 29) // a third decimal rounds, not truncates
  assert.equal(parseAmount('0.284'), 28)
})

test('what isn’t an amount is null', () => {
  for (const bad of [
    '',
    '   ',
    'abc',
    '12.34.56',
    '1,23',
    'N/A',
    '--5',
    '12 DR',
    null,
    undefined,
  ]) {
    assert.equal(parseAmount(bad), null, String(bad))
  }
})

test('dates come out as YYYY-MM-DD from the usual formats', () => {
  assert.equal(parseDate('2026-03-04'), '2026-03-04')
  assert.equal(parseDate('2026-03-04T10:00:00Z'), '2026-03-04')
  assert.equal(parseDate('2026/3/4'), '2026-03-04')
  assert.equal(parseDate('3/4/2026'), '2026-03-04')
  assert.equal(parseDate('03/04/26'), '2026-03-04')
  assert.equal(parseDate('3-4-2026'), '2026-03-04')
  assert.equal(parseDate('3/4/2026 10:15 AM'), '2026-03-04')
  assert.equal(parseDate('04.03.2026', 'dmy'), '2026-03-04')
  assert.equal(parseDate('13/03/2026', 'dmy'), '2026-03-13')
  assert.equal(parseDate('Mar 4, 2026'), '2026-03-04')
  assert.equal(parseDate('March 4 2026'), '2026-03-04')
  assert.equal(parseDate('4 Mar 2026'), '2026-03-04')
  assert.equal(parseDate('Sept 4, 2026'), '2026-09-04')
})

test('a date that does not exist is null, not a quiet different day', () => {
  for (const bad of ['2/30/2026', '13/1/2026', '2026-02-29', '0/5/2026', '', 'yesterday', null]) {
    assert.equal(parseDate(bad), null, String(bad))
  }
  assert.equal(parseDate('2024-02-29'), '2024-02-29') // a leap day is real
})

test('the order of a slashed date is read from the column, month first when nothing says', () => {
  assert.equal(detectDateOrder(['01/02/2026', '03/04/2026']), 'mdy')
  assert.equal(detectDateOrder(['01/02/2026', '25/04/2026']), 'dmy')
  assert.equal(detectDateOrder(['2026-01-02']), 'ymd')
  assert.equal(detectDateOrder([]), 'mdy')
})

// --- whole statements -------------------------------------------------------------

const CHECKING = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,03/04/2026,"HOME DEPOT #4412 ATLANTA GA",-84.17,DEBIT_CARD,1520.33,,
DEBIT,03/05/2026,"SQ *JOES COFFEE",-4.50,DEBIT_CARD,1515.83,,
CREDIT,03/06/2026,"ACME CONSULTING PAYMENT",1500.00,ACH_CREDIT,3015.83,,
`

test('a checking account export: spending is negative, deposits positive, the balance is ignored', () => {
  const s = readStatement(CHECKING)
  assert.equal(s.ok, true)
  assert.equal(s.spendingIs, 'negative')
  assert.deepEqual(
    s.lines.map((l) => [l.date, l.description, l.cents, l.direction]),
    [
      ['2026-03-04', 'HOME DEPOT #4412 ATLANTA GA', 8417, 'out'],
      ['2026-03-05', 'SQ *JOES COFFEE', 450, 'out'],
      ['2026-03-06', 'ACME CONSULTING PAYMENT', 150000, 'in'],
    ],
  )
  assert.equal(s.columns.date, 1) // Posting Date: the only date there is
  assert.equal(s.columns.amount, 3)
})

const AMEX = `Date,Description,Amount
03/04/2026,AMAZON MARKETPLACE,42.10
03/05/2026,UBER TRIP,18.75
03/10/2026,ONLINE PAYMENT - THANK YOU,-500.00
`

test('a card export that shows spending as positive is read that way', () => {
  const s = readStatement(AMEX)
  assert.equal(s.spendingIs, 'positive')
  assert.deepEqual(
    s.lines.map((l) => [l.cents, l.direction]),
    [
      [4210, 'out'],
      [1875, 'out'],
      [50000, 'in'],
    ],
  )
})

test('the person can flip which sign is spending', () => {
  const s = readStatement(AMEX, { spendingIs: 'negative' })
  assert.deepEqual(
    s.lines.map((l) => l.direction),
    ['in', 'in', 'out'],
  )
})

const CARD = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
03/04/2026,03/05/2026,STAPLES 0123,Shopping,Sale,-23.99,
03/06/2026,03/07/2026,Payment Thank You,,Payment,200.00,
`

test('the transaction date is preferred to the post date', () => {
  const s = readStatement(CARD)
  assert.equal(s.columns.date, 0)
  assert.equal(s.lines[0].date, '2026-03-04')
  assert.equal(s.lines[0].description, 'STAPLES 0123')
})

const BANK_WITH_PREAMBLE = `Account Summary
Account number,****1234
Report date,03/31/2026

Date,Description,Withdrawals,Deposits,Balance
03/04/2026,Hardware store,84.17,,1520.33
03/06/2026,Client payment,,1500.00,3020.33
03/07/2026,Bank fee,12.00,,3008.33
`

test('lines of account details above the header, and separate debit and credit columns, are handled', () => {
  const s = readStatement(BANK_WITH_PREAMBLE)
  assert.equal(s.ok, true)
  assert.equal(s.spendingIs, 'separate')
  assert.deepEqual(
    s.lines.map((l) => [l.date, l.cents, l.direction]),
    [
      ['2026-03-04', 8417, 'out'],
      ['2026-03-06', 150000, 'in'],
      ['2026-03-07', 1200, 'out'],
    ],
  )
  // The line number is the one in the file, preamble included.
  assert.equal(s.lines[0].line, 6)
})

const NO_HEADER = `03/04/2026,"HOME DEPOT #4412",-84.17,1520.33
03/05/2026,"COFFEE",-4.50,1515.83
`

test('a file with no header is read from what is in its columns', () => {
  const s = readStatement(NO_HEADER)
  assert.equal(s.ok, true)
  assert.deepEqual(s.headers, ['Column 1', 'Column 2', 'Column 3', 'Column 4'])
  assert.deepEqual(
    s.lines.map((l) => [l.date, l.description, l.cents, l.direction]),
    [
      ['2026-03-04', 'HOME DEPOT #4412', 8417, 'out'],
      ['2026-03-05', 'COFFEE', 450, 'out'],
    ],
  )
})

const PAYPAL = `"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID"
"03/04/2026","10:00:00","PST","A Client","Payment Received","Completed","USD","100.00","-3.20","96.80","ABC"
"03/05/2026","11:00:00","PST","Supplier","Payment Sent","Completed","USD","-25.00","0.00","-25.00","DEF"
`

test('a payment processor’s export: the amount before fees is the one used', () => {
  const s = readStatement(PAYPAL)
  assert.equal(s.ok, true)
  assert.deepEqual(
    s.lines.map((l) => [l.description, l.cents, l.direction]),
    [
      ['A Client', 10000, 'in'],
      ['Supplier', 2500, 'out'],
    ],
  )
})

test('day-first dates are read when the file’s dates say so', () => {
  const s = readStatement('Date;Description;Amount\n25/03/2026;Shop;-10,00\n')
  // A decimal comma isn't read (this is a US app); the line is reported, not guessed at.
  assert.equal(s.ok, false)
  const t = readStatement(
    'Date;Description;Amount\n25/03/2026;Shop;-10.00\n04/05/2026;Other;-2.00\n',
  )
  assert.equal(t.ok, true)
  assert.equal(t.dateOrder, 'dmy')
  assert.deepEqual(
    t.lines.map((l) => l.date),
    ['2026-03-25', '2026-05-04'],
  )
})

test('lines come back oldest first, and rows with no usable date or amount are counted, not guessed at', () => {
  const s = readStatement(`Date,Description,Amount
03/09/2026,Later,-1.00
03/02/2026,Earlier,-2.00
PENDING,Not yet posted,-3.00
03/05/2026,No amount,
Total,,-6.00
`)
  assert.deepEqual(
    s.lines.map((l) => l.description),
    ['Earlier', 'Later'],
  )
  assert.equal(s.unreadable, 3)
})

test('a zero amount is not a transaction', () => {
  const s = readStatement(
    'Date,Description,Amount\n03/02/2026,Free thing,0.00\n03/03/2026,Real,-5.00\n',
  )
  assert.equal(s.lines.length, 1)
  assert.equal(s.unreadable, 1)
})

test('the person can point at the right columns when the guess is wrong', () => {
  const text = 'When,Who,How much\n03/04/2026,Shop,-9.99\n'
  const guess = readStatement(text)
  assert.equal(guess.ok, false)
  const fixed = readStatement(text, { columns: { date: 0, description: 1, amount: 2 } })
  assert.equal(fixed.ok, true)
  assert.deepEqual(
    fixed.lines.map((l) => [l.date, l.description, l.cents]),
    [['2026-03-04', 'Shop', 999]],
  )
})

test('what can’t be read says why', () => {
  assert.match(readStatement('').problem, /nothing in it/)
  assert.match(readStatement('just,some,words\nand,more,words\n').problem, /date|amount/)
  assert.match(readStatement('Date,Description,Amount\nfoo,bar,baz\n').problem, /no lines/)
  const huge = 'Date,Description,Amount\n' + '03/04/2026,x,-1.00\n'.repeat(5001)
  assert.match(readStatement(huge).problem, /5,000/)
})

// --- names ------------------------------------------------------------------------

test('a name the bank wrote in capitals is set in ordinary case, and the processors’ prefixes go', () => {
  assert.equal(vendorFromDescription('HOME DEPOT #4412'), 'Home Depot #4412')
  assert.equal(vendorFromDescription('SQ *JOES COFFEE'), 'Joes Coffee')
  assert.equal(vendorFromDescription('TST* PIZZA PLACE'), 'Pizza Place')
  assert.equal(vendorFromDescription('PAYPAL *ETSY SELLER'), 'Etsy Seller')
  assert.equal(vendorFromDescription('AT&T-MOBILITY'), 'At&t-Mobility')
})

test('a name with any lowercase in it is left as the bank wrote it', () => {
  assert.equal(vendorFromDescription('Amazon Mktp US*2K4XY'), 'Amazon Mktp US*2K4XY')
  assert.equal(vendorFromDescription('  Staples   0123 '), 'Staples 0123')
  assert.equal(vendorFromDescription(''), '')
  assert.equal(vendorFromDescription(null), '')
  assert.equal(vendorFromDescription('1234'), '1234')
})

// --- which sign is spending -------------------------------------------------------------

const statement = (header, ...rows) => readStatement([header, ...rows].join('\n'))
const directions = (s) => s.lines.map((l) => l.direction)

test('an account that’s mostly paid into is read by its running balance', () => {
  const oldestFirst = statement(
    'Date,Description,Amount,Running Bal.',
    '03/02/2026,UBER USA EDI,210.00,710.00',
    '03/09/2026,UBER USA EDI,185.50,895.50',
    '03/10/2026,SHELL,-40.00,855.50',
    '03/16/2026,UBER USA EDI,190.25,1045.75',
  )
  assert.equal(oldestFirst.spendingIs, 'negative')
  assert.deepEqual(directions(oldestFirst), ['in', 'in', 'out', 'in'])
  const newestFirst = statement(
    'Date,Description,Amount,Balance',
    '03/16/2026,UBER USA EDI,190.25,1045.75',
    '03/10/2026,SHELL,-40.00,855.50',
    '03/09/2026,UBER USA EDI,185.50,895.50',
    '03/02/2026,UBER USA EDI,210.00,710.00',
  )
  assert.equal(newestFirst.spendingIs, 'negative')
})

test('a column marking debits and credits says which sign is which', () => {
  const s = statement(
    'Details,Posting Date,Description,Amount,Type',
    'CREDIT,03/02/2026,UBER,210.00,ACH_CREDIT',
    'CREDIT,03/09/2026,UBER,185.50,ACH_CREDIT',
    'DEBIT,03/10/2026,SHELL,-40.00,DEBIT_CARD',
  )
  assert.equal(s.spendingIs, 'negative')
  assert.deepEqual(directions(s), ['in', 'in', 'out'])
  // "Credit card payment" is no sign of money coming in.
  const card = statement(
    'Date,Description,Amount,Type',
    '03/02/2026,A,10.00,Purchase',
    '03/03/2026,B,11.00,Purchase',
    '03/09/2026,C,-21.00,Credit Card Payment',
  )
  assert.equal(card.spendingIs, 'positive')
})

test('wording that only means money arriving is taken at its word', () => {
  const s = statement(
    'Date,Description,Amount',
    '03/02/2026,DOORDASH PAYOUT,210.00',
    '03/09/2026,MOBILE DEPOSIT,185.50',
    '03/10/2026,SHELL,-40.00',
  )
  assert.equal(s.spendingIs, 'negative')
  assert.deepEqual(directions(s), ['in', 'in', 'out'])
})

test('a card with a balance owed is still read by its payment’s wording', () => {
  const s = statement(
    'Date,Description,Amount,Balance',
    '03/02/2026,AMAZON,40.00,140.00',
    '03/03/2026,UBER,10.00,150.00',
    '03/09/2026,PAYMENT - THANK YOU,-150.00,0.00',
  )
  assert.equal(s.spendingIs, 'positive')
})

test('a balance that doesn’t add up is ignored, and the commoner sign stands', () => {
  const s = statement(
    'Date,Description,Amount,Balance',
    '03/02/2026,A,-10.00,500.00',
    '03/03/2026,B,-11.00,777.00',
    '03/04/2026,C,-12.00,123.00',
    '03/09/2026,D,30.00,9.00',
  )
  assert.equal(s.spendingIs, 'negative')
})
