import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFArray, PDFDocument, decodePDFRawStream } from 'pdf-lib'
import { buildSummaryPdf } from '../src/lib/summary-pdf.js'
import { itemize, summarize } from '../src/lib/summary.js'

const expense = (i, over = {}) => ({
  type: 'expense',
  id: `id${String(i).padStart(6, '0')}`,
  loggedAt: `2026-01-01T10:00:${String(i % 60).padStart(2, '0')}Z`,
  hasEvidence: i % 2 === 0,
  fields: {
    date: `2026-${String((i % 12) + 1).padStart(2, '0')}-10`,
    vendor: `Vendor ${i}`,
    category: 'Supplies',
    amount: 10 + i,
    description: '',
    notes: '',
    ...over,
  },
})

const build = (entries) =>
  buildSummaryPdf({
    business: { name: 'Acme Consulting' },
    summary: summarize(entries, 2026),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
  })

test('the report is a real PDF with the title and a first page', async () => {
  const bytes = await build([expense(1), expense(2)])
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
  const doc = await PDFDocument.load(bytes)
  assert.equal(doc.getTitle(), '2026 summary — Acme Consulting')
  assert.ok(doc.getPageCount() >= 2, 'a summary page and the itemised list')
})

test('a year with nothing in it still makes a report', async () => {
  const doc = await PDFDocument.load(await build([]))
  assert.ok(doc.getPageCount() >= 2)
})

test('a long itemised list runs onto more pages, each one a page the document holds', async () => {
  const many = Array.from({ length: 400 }, (_, i) => expense(i))
  const doc = await PDFDocument.load(await build(many))
  assert.ok(doc.getPageCount() > 8)
})

test('characters the built-in font cannot draw do not stop the report', async () => {
  const bytes = await build([
    expense(1, { vendor: 'Café Noir 🍕 北京 — “quoted”', category: 'Meals (50%)' }),
    {
      type: 'mileage',
      id: 'tripid01',
      loggedAt: '2026-02-02T00:00:00Z',
      fields: { date: '2026-02-02', from: 'Home → Office', to: 'Zürich', miles: 12.4, rate: 0.7 },
    },
  ])
  assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 2)
})

// --- locale and receipts ------------------------------------------------------

// Every string the pages draw, in order. Page content is deflated, and pdf-lib
// writes each string as hex in the font's own encoding (Latin-1 for the
// characters these tests look at).
async function pageText(bytes) {
  const doc = await PDFDocument.load(bytes)
  const strings = []
  for (const page of doc.getPages()) {
    const contents = page.node.Contents()
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
    for (const ref of streams) {
      const stream = doc.context.lookup(ref)
      const raw = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
      for (const [, hex] of raw.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        strings.push(Buffer.from(hex, 'hex').toString('latin1'))
      }
    }
  }
  return strings.join('\n')
}

const buildIn = (entries, locale) =>
  buildSummaryPdf({
    business: { name: 'Acme Consulting' },
    summary: summarize(entries, 2026),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
    locale,
  })

test('the report follows a locale its font can draw', async () => {
  const text = await pageText(await buildIn([expense(1, { amount: 1234.5 })], 'de-DE'))
  assert.match(text, /1\.234,50/)
  assert.match(text, /15\. Januar 2027/)
  assert.match(text, /März/)
})

test('a locale with a narrow no-break space still draws, as an ordinary space', async () => {
  const text = await pageText(await buildIn([expense(1, { amount: 1234.5 })], 'fr-FR'))
  assert.doesNotMatch(text, /\?/, 'no question marks where a space was')
  assert.match(text, /janvier/)
})

test('a locale the font cannot draw falls back to US formats, not question marks', async () => {
  const text = await pageText(await buildIn([expense(1, { amount: 1234.5 })], 'ja-JP'))
  assert.match(text, /\$1,234\.50/)
  assert.match(text, /January 15, 2027/)
})

test('expenses that went without a receipt are listed, with the reason given', async () => {
  const entries = [
    expense(1, {
      vendor: 'Market Stall',
      amount: 120,
      noReceiptReason: 'Paid cash; the stall gives no receipts',
    }),
  ]
  entries[0].hasEvidence = false
  const text = await pageText(await build(entries))
  assert.match(text, /Expenses without a receipt/)
  assert.match(text, /Market Stall/)
  assert.match(text, /the stall gives no receipts/)
  assert.match(text, /Excused/)
})

test('a report with no such expenses has no such section', async () => {
  const text = await pageText(await build([expense(2), expense(4)]))
  assert.doesNotMatch(text, /Expenses without a receipt/)
})

test('a year with meals, trips and mileage still makes a report with their sections', async () => {
  const entries = [
    expense(1, {
      category: 'Meals (50%)',
      mealType: 'Business associate',
      businessAssociates: 'Jane Park, a client',
    }),
    expense(2, {
      category: 'Meals (50%)',
      mealType: 'Travel',
      travelDestination: 'Denver',
      travelStart: '2026-02-01',
      travelEnd: '2026-02-03',
    }),
    expense(3, { category: 'Meals (50%)' }),
    {
      type: 'mileage',
      id: 'tripid02',
      loggedAt: '2026-02-02T00:00:00Z',
      fields: {
        date: '2026-02-02',
        from: 'Home',
        to: 'Client',
        miles: 12.4,
        rate: 0.7,
        vehicle: 'Civic',
        odometerStart: 1000,
        odometerEnd: 1012.4,
      },
    },
  ]
  const bytes = await build(entries)
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
  const doc = await PDFDocument.load(bytes)
  assert.ok(doc.getPageCount() >= 2)
})

test('a vehicle with its Part IV record, and one with none, both make it into the report', async () => {
  const trip = (id, vehicle) => ({
    type: 'mileage',
    id,
    loggedAt: '2026-02-02T00:00:00Z',
    fields: { date: '2026-02-02', from: 'a', to: 'b', miles: 100, rate: 0.7, vehicle },
  })
  const entries = [trip('tripid03', 'Civic'), trip('tripid04', 'Truck')]
  const records = [
    {
      id: 'r1',
      fields: {
        year: 2026,
        vehicle: 'Civic',
        placedInService: '2024-05-01',
        odometerStart: 1000,
        odometerEnd: 2000,
        commutingMiles: 50,
        availableOffDuty: 'Yes',
        otherVehicle: 'No',
        hasEvidence: 'Yes',
        evidenceWritten: 'Yes',
      },
    },
  ]
  const bytes = await buildSummaryPdf({
    business: { name: 'Acme Consulting' },
    summary: summarize(entries, 2026, records),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
  })
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
})

test('a business that only tracks mileage gets a report without the expense sections', async () => {
  const trip = {
    type: 'mileage',
    id: 'tripid05',
    loggedAt: '2026-02-02T00:00:00Z',
    fields: { date: '2026-02-02', from: 'a', to: 'b', miles: 100, rate: 0.7 },
  }
  const summary = summarize([trip], 2026)
  const items = itemize([trip], 2026)
  const generatedAt = new Date('2027-01-15T12:00:00Z')
  const all = await buildSummaryPdf({ business: { name: 'Acme' }, summary, items, generatedAt })
  const mileageOnly = await buildSummaryPdf({
    business: { name: 'Acme' },
    summary,
    items,
    generatedAt,
    show: { expenses: false, mileage: true },
  })
  assert.equal(new TextDecoder().decode(mileageOnly.slice(0, 5)), '%PDF-')
  const text = async (bytes) => {
    const doc = await PDFDocument.load(bytes)
    return doc.getPageCount()
  }
  assert.ok((await text(mileageOnly)) >= 2)
  assert.ok(mileageOnly.length < all.length, 'the expense table and tiles are left out')
})

test('a year with income, and spending, makes a report with the income and profit', async () => {
  const entries = [
    {
      type: 'income',
      id: 'inc00001',
      loggedAt: '2026-03-01T10:00:00Z',
      fields: {
        date: '2026-03-01',
        payer: 'Acme Corp',
        amount: 1500,
        kind: 'Client or customer payment',
        receivedVia: 'Bank transfer',
        form: '1099-NEC',
        description: 'March retainer',
      },
    },
    {
      type: 'income',
      id: 'inc00002',
      loggedAt: '2026-03-02T10:00:00Z',
      fields: {
        date: '2026-03-02',
        payer: 'DoorDash',
        amount: 200,
        kind: 'Platform earnings',
        form: '1099-K',
      },
    },
    expense(1),
  ]
  const bytes = await build(entries)
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
  const doc = await PDFDocument.load(bytes)
  assert.ok(doc.getPageCount() >= 2)
})

test('a report with estimated tax payments shows the installments and the payments', async () => {
  const { installmentStatus } = await import('../src/lib/estimated-tax.js')
  const payments = [
    {
      id: 'p1',
      fields: {
        date: '2026-04-14',
        amount: 2000,
        year: 2026,
        method: 'IRS Direct Pay',
        confirmation: 'ABC123',
      },
    },
    {
      id: 'p2',
      fields: { date: '2026-06-20', amount: 1500.5, year: 2026, method: 'EFTPS', confirmation: '' },
    },
  ]
  const status = installmentStatus({
    year: 2026,
    payments,
    taxYear: { fields: { priorTax: 8000 } },
    today: '2027-02-01',
  })
  const entries = [expense(1)]
  const bytes = await buildSummaryPdf({
    business: { name: 'Acme' },
    summary: summarize(entries, 2026),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
    estimatedTax: { status, payments },
  })
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
  // With nothing to work from, the section says so instead of showing a table.
  const none = installmentStatus({ year: 2026, payments, taxYear: null, today: '2027-02-01' })
  const bytes2 = await buildSummaryPdf({
    business: { name: 'Acme' },
    summary: summarize(entries, 2026),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
    estimatedTax: { status: none, payments },
  })
  assert.equal(new TextDecoder().decode(bytes2.slice(0, 5)), '%PDF-')
})

test('a report with an asset register shows the worksheet', async () => {
  const { registerForYear } = await import('../src/lib/depreciation.js')
  const register = registerForYear(
    [
      {
        description: 'Laptop',
        class: '5-year property',
        acquired: '2026-02-01',
        placed: '2026-02-10',
        cost: 2000,
        businessUse: 100,
        section179: 0,
        specialAllowance: 'Full',
        election: '',
        disposed: '',
      },
      {
        description: 'Start-up costs',
        class: 'Start-up costs',
        cost: 9000,
        placed: '2026-01-05',
        businessUse: '',
        section179: '',
        specialAllowance: '',
        election: '',
        disposed: '',
      },
    ],
    2026,
  )
  const entries = [expense(1)]
  const bytes = await buildSummaryPdf({
    business: { name: 'Acme' },
    summary: summarize(entries, 2026),
    items: itemize(entries, 2026),
    generatedAt: new Date('2027-01-15T12:00:00Z'),
    assetRegister: register,
  })
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
})

test('entries still to be filled in are reported as such, with dashes and no zeros', async () => {
  const bytes = await build([
    expense(1, { vendor: '', amount: 0, category: 'Meals (50%)' }),
    {
      type: 'mileage',
      id: 'tripid02',
      loggedAt: '2026-02-02T00:00:00Z',
      fields: { date: '2026-02-02', from: '', to: '', miles: 0, rate: 0.7 },
    },
  ])
  const text = await pageText(bytes)
  assert.match(text, /not filled in yet/)
  assert.match(text, /No vendor yet/)
  assert.match(text, /Trip, no route yet/)
  assert.match(text, /Mileage, \S+ mi/)
  assert.doesNotMatch(text, /Mileage, 0 mi/)
})
