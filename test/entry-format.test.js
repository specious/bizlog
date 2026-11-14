import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildExpenseRow,
  buildMileageRow,
  buildEvidenceFilename,
  buildEvidenceFolderName,
} from '../src/lib/entry-format.js'
import { EXPENSE_HEADERS, MILEAGE_HEADERS } from '../src/lib/google-api.js'
import { parseExpenseRow, parseMileageRow } from '../src/lib/ledger.js'
import { tripCents } from '../src/lib/money.js'

const expenseFields = {
  date: '2026-09-18',
  vendor: 'Office Depot',
  amount: '12.5',
  category: 'Supplies',
  paymentMethod: 'Cash',
  description: 'printer paper',
  notes: 'rush order',
}
const mileageFields = {
  date: '2026-09-18',
  from: 'Home office',
  to: 'Client site',
  purpose: 'site visit',
  miles: '12.4',
  rate: '0.76',
  notes: 'traffic',
}

// Reads a built row by *header name*, so these tests fail if the builders,
// the header lists, and the parsers ever drift out of column alignment.
const at = (headers, row, header) => row[headers.indexOf(header)]

test('expense row: every value lands under the header it belongs to', () => {
  const row = buildExpenseRow(
    expenseFields,
    'https://drive.example/r',
    'a1b2c3d4',
    '2026-09-18T14:15:00.000Z',
    '2026-10-01T09:00:00.000Z',
  )
  assert.equal(row.length, EXPENSE_HEADERS.length)
  const get = (h) => at(EXPENSE_HEADERS, row, h)
  assert.equal(get('Date'), "'2026-09-18")
  assert.equal(get('Vendor / Payee'), 'Office Depot')
  assert.equal(get('Amount'), 12.5, 'a number, not text: see the locale test below')
  assert.equal(get('Category'), 'Supplies')
  assert.equal(get('Payment Method'), 'Cash')
  assert.equal(get('Business Purpose'), 'printer paper')
  assert.equal(get('Receipt'), '=HYPERLINK("https://drive.example/r","Receipt")')
  assert.equal(get('Notes'), 'rush order')
  assert.equal(get('Logged At'), "'2026-09-18T14:15:00.000Z")
  assert.equal(get('Entry ID'), "'a1b2c3d4", 'forced to text, like the dates')
  assert.equal(get('Edited At'), "'2026-10-01T09:00:00.000Z")
  assert.equal(get('No Receipt Reason'), '', 'a receipt is linked, so there is no reason')
})

test('mileage row: every value lands under the header it belongs to', () => {
  const row = buildMileageRow(
    mileageFields,
    'https://drive.example/e',
    'c3d4e5f6',
    '2026-09-18T08:00:00.000Z',
  )
  assert.equal(row.length, MILEAGE_HEADERS.length)
  const get = (h) => at(MILEAGE_HEADERS, row, h)
  assert.equal(get('Date'), "'2026-09-18")
  assert.equal(get('From'), 'Home office')
  assert.equal(get('To'), 'Client site')
  assert.equal(get('Business Purpose'), 'site visit')
  assert.equal(get('Miles'), 12.4)
  assert.equal(get('Rate ($/mi)'), 0.76)
  assert.equal(get('Amount'), 9.42) // 12.4 * 0.76 = 9.424
  assert.equal(get('Evidence'), '=HYPERLINK("https://drive.example/e","Evidence")')
  assert.equal(get('Notes'), 'traffic')
  assert.equal(get('Logged At'), "'2026-09-18T08:00:00.000Z")
  assert.equal(get('Entry ID'), "'c3d4e5f6")
  assert.equal(get('Edited At'), '', 'a never-edited entry has no Edited At')
})

test('an all-digit Entry ID survives the Sheet, leading zeros and all', () => {
  // Written as a plain cell, Sheets would store "00123456" as the number 123456.
  const row = buildExpenseRow(expenseFields, null, '00123456', 't')
  assert.equal(at(EXPENSE_HEADERS, row, 'Entry ID'), "'00123456")
  // A row from before that fix, already turned into a number, is still found.
  const legacy = parseExpenseRow(['2026-01-05', 'V', 1, '', '', '', '', '', 't', 123456], [], 2)
  assert.equal(legacy.id, '00123456')
})

test('optional cells stay empty rather than holding placeholders', () => {
  const row = buildExpenseRow({ ...expenseFields, description: '', notes: '' }, null, null, 't')
  assert.equal(at(EXPENSE_HEADERS, row, 'Receipt'), '')
  assert.equal(at(EXPENSE_HEADERS, row, 'Entry ID'), '')
  assert.equal(at(EXPENSE_HEADERS, row, 'Business Purpose'), '')
  assert.equal(at(EXPENSE_HEADERS, row, 'Edited At'), '')
})

// Simulates what the Sheets API hands back for a written row: text-forced
// cells lose their leading apostrophe, numeric columns come back as
// numbers, and a HYPERLINK formula reads as its display text in the plain
// values but as the full formula when read with the FORMULA render option.
function readBack(row, numericHeaders, headers) {
  const main = row.map((cell, i) => {
    if (typeof cell === 'string' && cell.startsWith("'")) return cell.slice(1)
    if (typeof cell === 'string' && cell.startsWith('=HYPERLINK')) return /,"(.*)"\)$/.exec(cell)[1]
    if (numericHeaders.includes(headers[i]) && cell !== '') return Number(cell)
    return cell
  })
  return { main, formulas: row }
}

test('expense: write -> Sheets -> read round-trips exactly', () => {
  const row = buildExpenseRow(
    expenseFields,
    'https://drive.example/r',
    'a1b2c3d4',
    '2026-09-18T14:15:00.000Z',
  )
  const { main, formulas } = readBack(row, ['Amount'], EXPENSE_HEADERS)
  const entry = parseExpenseRow(main, formulas, 7)
  assert.equal(entry.rowNumber, 7)
  assert.equal(entry.id, 'a1b2c3d4')
  assert.equal(entry.loggedAt, '2026-09-18T14:15:00.000Z')
  assert.equal(entry.evidenceUrl, 'https://drive.example/r')
  assert.deepEqual(entry.fields, {
    date: '2026-09-18',
    vendor: 'Office Depot',
    amount: 12.5,
    category: 'Supplies',
    paymentMethod: 'Cash',
    description: 'printer paper',
    notes: 'rush order',
    noReceiptReason: '',
    mealType: '',
    businessAssociates: '',
    travelDestination: '',
    travelStart: '',
    travelEnd: '',
  })
})

test('mileage: write -> Sheets -> read round-trips exactly', () => {
  const row = buildMileageRow(mileageFields, null, 'c3d4e5f6', '2026-09-18T08:00:00.000Z')
  const { main, formulas } = readBack(row, ['Miles', 'Rate ($/mi)', 'Amount'], MILEAGE_HEADERS)
  const entry = parseMileageRow(main, formulas, 2)
  assert.equal(entry.id, 'c3d4e5f6')
  assert.equal(entry.evidenceUrl, null)
  assert.deepEqual(entry.fields, {
    date: '2026-09-18',
    from: 'Home office',
    to: 'Client site',
    purpose: 'site visit',
    miles: 12.4,
    rate: 0.76,
    notes: 'traffic',
    vehicle: '',
    odometerStart: '',
    odometerEnd: '',
  })
})

test('a meal with a business associate round-trips, and so does the trip detail of a travel meal', () => {
  const withAssociate = {
    ...expenseFields,
    category: 'Meals (50%)',
    mealType: 'Business associate',
    businessAssociates: 'Jane Park (client)',
  }
  const row = buildExpenseRow(withAssociate, null, 'a1b2c3d4', 't')
  assert.equal(at(EXPENSE_HEADERS, row, 'Meal Type'), 'Business associate')
  assert.equal(at(EXPENSE_HEADERS, row, 'Business Associates'), 'Jane Park (client)')
  const back = parseExpenseRow(readBack(row, ['Amount'], EXPENSE_HEADERS).main, [], 2)
  assert.equal(back.fields.mealType, 'Business associate')
  assert.equal(back.fields.businessAssociates, 'Jane Park (client)')

  const onTrip = {
    ...expenseFields,
    category: 'Meals (50%)',
    mealType: 'Travel',
    travelDestination: 'Denver, CO',
    travelStart: '2026-09-16',
    travelEnd: '2026-09-18',
  }
  const tripRow = buildExpenseRow(onTrip, null, 'a1b2c3d5', 't')
  // Dates are forced to text like every other date in the Sheet.
  assert.equal(at(EXPENSE_HEADERS, tripRow, 'Travel Start'), "'2026-09-16")
  const tripBack = parseExpenseRow(readBack(tripRow, ['Amount'], EXPENSE_HEADERS).main, [], 2)
  assert.deepEqual(
    [tripBack.fields.travelDestination, tripBack.fields.travelStart, tripBack.fields.travelEnd],
    ['Denver, CO', '2026-09-16', '2026-09-18'],
  )
})

test('a trip with a vehicle and odometer readings round-trips; a reading of 0 is a reading', () => {
  const fields = {
    ...mileageFields,
    vehicle: 'Honda CR-V',
    odometerStart: '48210.5',
    odometerEnd: '48222.9',
  }
  const row = buildMileageRow(fields, null, 'c3d4e5f6', 't')
  assert.equal(at(MILEAGE_HEADERS, row, 'Vehicle'), 'Honda CR-V')
  assert.equal(at(MILEAGE_HEADERS, row, 'Odometer Start'), 48210.5, 'a number, not text')
  const back = parseMileageRow(
    readBack(
      row,
      ['Miles', 'Rate ($/mi)', 'Amount', 'Odometer Start', 'Odometer End'],
      MILEAGE_HEADERS,
    ).main,
    [],
    2,
  )
  assert.deepEqual(
    [back.fields.vehicle, back.fields.odometerStart, back.fields.odometerEnd],
    ['Honda CR-V', 48210.5, 48222.9],
  )

  const zero = buildMileageRow(
    { ...mileageFields, odometerStart: '0', odometerEnd: '' },
    null,
    'c3d4e5f7',
    't',
  )
  assert.equal(at(MILEAGE_HEADERS, zero, 'Odometer Start'), 0)
  assert.equal(
    at(MILEAGE_HEADERS, zero, 'Odometer End'),
    '',
    'no reading is an empty cell, not a 0',
  )
})

test('rows written before these columns existed read back with them empty', () => {
  const twelve = buildExpenseRow(expenseFields, null, 'a1b2c3d4', 't').slice(0, 12)
  const entry = parseExpenseRow(twelve, [], 2)
  assert.equal(entry.fields.mealType, '')
  assert.equal(entry.fields.travelStart, '')
  const oldTrip = buildMileageRow(mileageFields, null, 'c3d4e5f6', 't').slice(0, 12)
  const trip = parseMileageRow(oldTrip, [], 2)
  assert.equal(trip.fields.vehicle, '')
  assert.equal(trip.fields.odometerStart, '')
})

test('parsing tolerates the API omitting trailing empty cells, and legacy rows with no id', () => {
  // Sheets drops trailing blanks: this row ends after "Logged At", with no
  // Entry ID / Edited At cells at all — as every pre-Entry-ID row does.
  const legacy = [
    '2026-01-05',
    'Old Vendor',
    30,
    'Supplies',
    'Card',
    '',
    '',
    '',
    '2026-01-05T10:00:00.000Z',
  ]
  const entry = parseExpenseRow(legacy, legacy, 4)
  assert.equal(entry.id, null)
  assert.equal(entry.evidenceUrl, null)
  assert.equal(entry.fields.vendor, 'Old Vendor')
  assert.equal(entry.fields.amount, 30)
  assert.equal(entry.fields.notes, '')
  assert.equal(parseMileageRow([], [], 2).id, null, 'a wholly blank row must not throw')
})

test('evidence filename: date, descriptor, and the same short id as the row', () => {
  const item = {
    id: '7f3a91c2-aaaa-bbbb-cccc-000000000001',
    type: 'expense',
    fields: { date: '2026-09-18', vendor: 'Hardware Store' },
  }
  assert.equal(
    buildEvidenceFilename(item, { name: 'IMG_0001.jpg' }),
    '2026-09-18 Hardware Store [7f3a91c2].jpg',
  )
})

test('evidence filename: unsafe characters are removed and whitespace collapsed', () => {
  const item = {
    id: 'abcdef12-0000',
    type: 'expense',
    fields: { date: '2026-09-18', vendor: 'Tools / Garden:  "Ctr" <A|B>?*' },
  }
  const name = buildEvidenceFilename(item, { name: 'x.png' })
  assert.equal(name, '2026-09-18 Tools Garden Ctr A B [abcdef12].png')
  assert.doesNotMatch(name, /[\\/:*?"<>|]/)
})

test('evidence filename: trips use the route; extension is preserved, defaulting to .jpg', () => {
  const trip = {
    id: 'c3d4e5f6-0',
    type: 'mileage',
    fields: { date: '2026-09-10', from: 'Home', to: 'Client' },
  }
  assert.equal(
    buildEvidenceFilename(trip, { name: 'shot.HEIC' }),
    '2026-09-10 Home to Client [c3d4e5f6].HEIC',
  )
  assert.equal(
    buildEvidenceFilename(trip, { name: 'no-extension' }),
    '2026-09-10 Home to Client [c3d4e5f6].jpg',
  )
  assert.equal(buildEvidenceFilename(trip, undefined), '2026-09-10 Home to Client [c3d4e5f6].jpg')
})

test('evidence filename: an over-long vendor is truncated, not allowed to blow the name up', () => {
  const item = {
    id: '12345678-0',
    type: 'expense',
    fields: { date: '2026-09-18', vendor: 'x'.repeat(200) },
  }
  const name = buildEvidenceFilename(item, { name: 'a.jpg' })
  assert.equal(name, `2026-09-18 ${'x'.repeat(60)} [12345678].jpg`)
})

test('evidence filename: several files get a numbered suffix and share the folder name', () => {
  const item = {
    id: '7f3a91c2-aaaa',
    type: 'expense',
    fields: { date: '2026-09-18', vendor: 'Hardware Store' },
  }
  assert.equal(buildEvidenceFolderName(item), '2026-09-18 Hardware Store [7f3a91c2]')
  assert.equal(
    buildEvidenceFilename(item, { name: 'invoice.pdf' }, 2),
    '2026-09-18 Hardware Store [7f3a91c2] (2).pdf',
  )
  assert.equal(
    buildEvidenceFilename(item, { name: 'invoice.pdf' }),
    '2026-09-18 Hardware Store [7f3a91c2].pdf',
    'no index, no suffix — a lone file is named exactly as before',
  )
})

test('amounts, miles and rates are written as numbers so no spreadsheet locale can misread them', () => {
  // "1234.50" as text is read in the Sheet's own locale: in a German one the
  // "." is a thousands mark. A JSON number is the same in every locale.
  const expense = buildExpenseRow({ ...expenseFields, amount: '1234.5' }, null, 'a1b2c3d4', 't')
  assert.equal(typeof at(EXPENSE_HEADERS, expense, 'Amount'), 'number')
  assert.equal(at(EXPENSE_HEADERS, expense, 'Amount'), 1234.5)
  const trip = buildMileageRow(mileageFields, null, 'c3d4e5f6', 't')
  for (const header of ['Miles', 'Rate ($/mi)', 'Amount']) {
    assert.equal(typeof at(MILEAGE_HEADERS, trip, header), 'number', header)
  }
})

test("the Sheet's mileage Amount is the same figure the Ledger and the summary add up", () => {
  // Half-cent products that float arithmetic rounds either way.
  for (const [miles, rate] of [
    ['10.5', '0.67'],
    ['1', '0.725'],
    ['20.1', '0.67'],
    ['12.4', '0.76'],
    ['0.5', '0.585'],
  ]) {
    const row = buildMileageRow({ ...mileageFields, miles, rate }, null, 'c3d4e5f6', 't')
    const amount = at(MILEAGE_HEADERS, row, 'Amount')
    assert.equal(Math.round(amount * 100), tripCents({ miles, rate }), `${miles} mi at ${rate}`)
  }
})

test('an expense with no receipt can say why, in its own column', () => {
  const reason = 'Transportation — receipt not readily available'
  const row = buildExpenseRow({ ...expenseFields, noReceiptReason: reason }, null, 'a1b2c3d4', 't')
  assert.equal(at(EXPENSE_HEADERS, row, 'No Receipt Reason'), reason)
  assert.equal(at(EXPENSE_HEADERS, row, 'Receipt'), '')
  const entry = parseExpenseRow(readBack(row, ['Amount'], EXPENSE_HEADERS).main, [], 3)
  assert.equal(entry.fields.noReceiptReason, reason)
})

test('a reason is never written beside a receipt it contradicts', () => {
  const row = buildExpenseRow(
    { ...expenseFields, noReceiptReason: 'Lost, or never given one' },
    'https://drive.example/r',
    'a1b2c3d4',
    't',
  )
  assert.equal(at(EXPENSE_HEADERS, row, 'No Receipt Reason'), '')
})

test('a row from a Sheet that predates the reason column still reads, with no reason', () => {
  const eleven = ['2026-01-05', 'V', 30, 'Supplies', 'Card', '', '', '', 't', 'abcd1234', '']
  assert.equal(parseExpenseRow(eleven, [], 2).fields.noReceiptReason, '')
})
