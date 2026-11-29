//
// The dates a regular drive falls on, for bringing in a route that was driven
// again and again: every Tuesday and Thursday, every other Monday, the 15th of
// each month. It only lists dates; whether the drive was made on each one is the
// person's to say (they tick the ones it was), because a pattern isn't a record
// of what happened. Pure, so it's tested.
//

export const MAX_REPEAT_DATES = 400

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

const DAY_MS = 86400000
const pad = (n) => String(n).padStart(2, '0')

// A day as a count of days since the epoch, so stepping is whole numbers (no
// daylight-saving hour to trip over), and back to YYYY-MM-DD.
const dayOf = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''))
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const back = new Date(t)
  // 2026-02-30 is not a day.
  return back.getUTCMonth() === Number(m[2]) - 1 ? t / DAY_MS : null
}
const isoOf = (day) => {
  const d = new Date(day * DAY_MS)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate()

//
// The dates from `from` to `to` (inclusive, YYYY-MM-DD) that a pattern falls on:
//   { mode: 'weekly', weekdays: [2, 4], every: 1 }   Tuesdays and Thursdays
//                                                   (every: 2 for every other week)
//   { mode: 'monthly', day: 15 }                    the 15th (a month too short for
//                                                   it gets its last day instead)
// Oldest first. A range that's backwards or unreadable, a pattern with no day in
// it, or more than MAX_REPEAT_DATES comes back as { dates: [], problem }.
//
export function repeatDates({ from, to, mode, weekdays = [], every = 1, day = 1 }) {
  const start = dayOf(from)
  const end = dayOf(to)
  if (start === null || end === null)
    return { dates: [], problem: 'Choose the first and last date.' }
  if (end < start) return { dates: [], problem: 'The last date is before the first.' }

  const dates = []
  if (mode === 'monthly') {
    const wanted = Math.min(31, Math.max(1, Math.round(Number(day)) || 1))
    const first = new Date(start * DAY_MS)
    let year = first.getUTCFullYear()
    let month = first.getUTCMonth() + 1
    for (;;) {
      const d = Math.min(wanted, daysInMonth(year, month))
      const iso = `${year}-${pad(month)}-${pad(d)}`
      const n = dayOf(iso)
      if (n > end) break
      if (n >= start) dates.push(iso)
      month++
      if (month > 12) {
        month = 1
        year++
      }
      if (dates.length > MAX_REPEAT_DATES) break
    }
  } else {
    const chosen = new Set(weekdays.map(Number).filter((d) => d >= 0 && d <= 6))
    if (chosen.size === 0) return { dates: [], problem: 'Choose at least one day of the week.' }
    const step = every === 2 ? 2 : 1
    // Weeks run Sunday to Saturday, counted from the week the range starts in.
    const firstWeek = start - new Date(start * DAY_MS).getUTCDay()
    for (let n = start; n <= end; n++) {
      const week = Math.floor((n - firstWeek) / 7)
      if (week % step !== 0) continue
      if (chosen.has(new Date(n * DAY_MS).getUTCDay())) dates.push(isoOf(n))
      if (dates.length > MAX_REPEAT_DATES) break
    }
  }

  if (dates.length > MAX_REPEAT_DATES) {
    return {
      dates: [],
      problem: `That’s more than ${MAX_REPEAT_DATES} dates. Choose a shorter range.`,
    }
  }
  if (dates.length === 0) return { dates: [], problem: 'No date in that range fits the pattern.' }
  return { dates, problem: null }
}

const ordinal = (n) => {
  const rest = n % 100
  if (rest >= 11 && rest <= 13) return `${n}th`
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`
}

// The pattern in words, for the cards it makes: "Every Tuesday and Thursday",
// "Every other Monday", "The 15th of each month".
export function describeRepeat({ mode, weekdays = [], every = 1, day = 1 }) {
  if (mode === 'monthly') return `The ${ordinal(Number(day) || 1)} of each month`
  const names = [...new Set(weekdays.map(Number))]
    .filter((d) => d >= 0 && d <= 6)
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS[d])
  const list =
    names.length <= 1
      ? (names[0] ?? 'week')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return every === 2 ? `Every other ${list}` : `Every ${list}`
}
