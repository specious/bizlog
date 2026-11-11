import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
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
