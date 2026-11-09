// Local calendar date, not UTC — new Date().toISOString() would return
// UTC and can land on the wrong day near midnight in timezones ahead of
// UTC. Subtracting the offset before converting shifts the wall-clock
// time such that toISOString()'s UTC read-out matches the local date.
export function todayISO() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

// All three formatters below tolerate not-yet-valid input (an empty
// string mid-edit, a stray non-numeric value) by degrading to a sane
// default rather than throwing — callers render these directly against
// live form state, before validation has necessarily passed.

export function formatMoney(amount) {
  const n = Number(amount)
  if (Number.isNaN(n)) return '$0.00'
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export function formatDateShort(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// A moment as a person would say it: "Nov 9, 2:11 PM". Empty for a
// missing or unparseable value.
export function formatStamp(iso) {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatMiles(miles) {
  const n = Number(miles)
  if (Number.isNaN(n)) return '0 mi'
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} mi`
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
