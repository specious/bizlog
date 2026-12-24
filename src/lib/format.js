import { getLocale } from './locale.js'

// Every formatter here follows the person's locale (see locale.js) unless it is
// handed one, which is how the PDF report picks a locale its font can draw.
// Only the look changes: amounts stay US dollars and dates stay ISO underneath.

// Local calendar date, not UTC — new Date().toISOString() would return
// UTC and can land on the wrong day near midnight in timezones ahead of
// UTC. Subtracting the offset before converting shifts the wall-clock
// time such that toISOString()'s UTC read-out matches the local date.
export function todayISO() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

// All the formatters below tolerate not-yet-valid input (an empty
// string mid-edit, a stray non-numeric value) by degrading to a sane
// default rather than throwing — callers render these directly against
// live form state, before validation has necessarily passed.

export function formatMoney(amount, locale = getLocale()) {
  const n = Number(amount)
  return (Number.isNaN(n) ? 0 : n).toLocaleString(locale, { style: 'currency', currency: 'USD' })
}

// A per-mile rate, which the IRS sets in tenths of a cent: "$0.70", "$0.725".
export function formatRate(rate, locale = getLocale()) {
  const n = Number(rate)
  return (Number.isNaN(n) ? 0 : n).toLocaleString(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  })
}

// "$0.70/mi" — the rate with its unit.
export const formatRatePerMile = (rate, locale) => `${formatRate(rate, locale)}/mi`

// A plain number as the locale writes it, up to `digits` decimals.
export function formatNumber(value, digits = 1, locale = getLocale()) {
  const n = Number(value)
  return (Number.isNaN(n) ? 0 : n).toLocaleString(locale, { maximumFractionDigits: digits })
}

export function formatMiles(miles, locale = getLocale()) {
  return `${formatNumber(miles, 1, locale)} mi`
}

// An entry's headline figure: what it cost or brought in, or how far it went.
// One not filled in yet shows a dash, so it can't be read as zero.
export function formatFigure(entry, locale) {
  if (entry.type === 'mileage') {
    return Number(entry.fields.miles) ? formatMiles(entry.fields.miles, locale) : '— mi'
  }
  return Number(entry.fields.amount) ? formatMoney(entry.fields.amount, locale) : '—'
}

// A stored figure as a form field holds it: '' when it was never filled in
// (which the Sheet reads back as 0).
export const figureText = (value) => (Number(value) ? String(value) : '')

// "Sep 15" — an ISO date (yyyy-mm-dd) without its year.
export function formatDateShort(iso, locale = getLocale()) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}

// "Tue, Sep 15" — an ISO date (yyyy-mm-dd) with its weekday, for choosing among dates.
export function formatWeekdayDate(iso, locale = getLocale()) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

// The line under an entry's title: its date, then what a bookkeeper would
// want to know at a glance — category and payment method for an expense,
// the purpose for a trip.
export function formatEntryDetail(item, locale) {
  const f = item.fields
  const parts = [formatDateShort(f.date, locale)]
  if (item.type === 'expense') {
    if (f.category) parts.push(f.category)
    if (f.paymentMethod) parts.push(f.paymentMethod)
    if (f.businessAssociates) parts.push(`with ${f.businessAssociates}`)
  } else if (item.type === 'income') {
    if (f.kind) parts.push(f.kind)
    if (f.receivedVia) parts.push(f.receivedVia)
  } else if (f.purpose) {
    parts.push(f.purpose)
  }
  return parts.join(' · ')
}

// The same for a phone's card, which has room for the entry's own words on a
// line of their own: `meta` is the date and how to file it, `note` what it was
// for. A trip's card has its purpose as the note, not tacked onto the date.
export function formatCardLines(item, locale) {
  const f = item.fields
  if (item.type === 'mileage') {
    const meta = [formatDateShort(f.date, locale), f.vehicle].filter(Boolean).join(' · ')
    return { meta, note: f.purpose || '' }
  }
  return { meta: formatEntryDetail(item, locale), note: f.description || '' }
}

// "September 2026" — a month and year, as a group heading.
export function formatMonthYear(year, month, locale = getLocale()) {
  return new Date(year, month - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
}

// "September" — a month's name, 1 to 12.
export function formatMonthName(month, locale = getLocale()) {
  return new Date(2000, month - 1, 1).toLocaleDateString(locale, { month: 'long' })
}

// "September 15, 2026" — a whole date, for a document.
export function formatDateLong(date, locale = getLocale()) {
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })
}

// A moment's day without its year, for things too old to say "3 h ago" of: "Nov 3".
export function formatDayOf(date, locale = getLocale()) {
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}

// A time of day with its seconds, for the activity log.
export function formatClockTime(date, locale = getLocale()) {
  return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
}

// A moment as a person would say it: "Nov 9, 2:11 PM". Empty for a
// missing or unparseable value.
export function formatStamp(iso, locale = getLocale()) {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

// Up to two uppercase letters for an avatar: first and last word of a
// name ("Ada Lovelace" -> "AL"), or the first character of an email when
// there's no name.
export function initials(name, email) {
  const words = (name || '').trim().split(/\s+/).filter(Boolean)
  if (words.length > 1) return (words[0][0] + words[words.length - 1][0]).toUpperCase()
  const single = words[0] || (email || '').trim()
  return single ? single[0].toUpperCase() : '?'
}
