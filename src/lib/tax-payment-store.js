import { createRecordStore } from './record-store.js'
import {
  TAX_PAYMENT_COLUMNS,
  TAX_PAYMENT_ID_COLUMN,
  TAX_YEAR_COLUMNS,
  TAX_YEAR_ID_COLUMN,
  buildTaxPaymentRow,
  buildTaxYearRow,
  parseTaxPaymentRow,
  parseTaxYearRow,
  sameTaxPaymentFields,
  sameTaxYearFields,
} from './estimated-tax.js'

//
// The Tax Payments and Tax Years tabs (see estimated-tax.js), through the record
// store. A payment has nothing to tell it from another (two in a day are fine); a
// year's details are one record per tax year.
//
const payments = createRecordStore({
  tab: 'Tax Payments',
  columns: TAX_PAYMENT_COLUMNS,
  idColumn: TAX_PAYMENT_ID_COLUMN,
  parse: parseTaxPaymentRow,
  build: buildTaxPaymentRow,
  same: sameTaxPaymentFields,
  isBlank: (r) => !(r.id || r.fields.date || r.fields.amount),
  // Newest payment first.
  sort: (a, b) => b.fields.date.localeCompare(a.fields.date),
})

const years = createRecordStore({
  tab: 'Tax Years',
  columns: TAX_YEAR_COLUMNS,
  idColumn: TAX_YEAR_ID_COLUMN,
  parse: parseTaxYearRow,
  build: buildTaxYearRow,
  same: sameTaxYearFields,
  isBlank: (r) => !(r.id || r.fields.year),
  sort: (a, b) => b.fields.year - a.fields.year,
  keyOf: (f) => String(Number(f.year)),
  duplicateMessage: (f) => `There are already details for ${f.year}. Open them to change them.`,
})

export const fetchTaxPayments = payments.fetch
export const saveTaxPayment = payments.save
export const deleteTaxPayment = payments.remove

export const fetchTaxYears = years.fetch
export const saveTaxYear = years.save
export const deleteTaxYear = years.remove
