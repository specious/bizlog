import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { decimalSeparator, getLocale, groupSeparator, setLocale } from '../src/lib/locale.js'
import {
  formatDateLong,
  formatDateShort,
  formatMiles,
  formatMoney,
  formatMonthName,
  formatMonthYear,
  formatNumber,
  formatRate,
  formatRatePerMile,
  formatStamp,
} from '../src/lib/format.js'
import { sanitizeNumeric, showDecimal } from '../src/lib/numeric.js'
import { formatAgo, formatClock } from '../src/lib/sync-status.js'

afterEach(() => setLocale('en-US'))

test('the default is US English, whatever machine the tests run on', () => {
  assert.equal(getLocale(), 'en-US')
  assert.equal(formatMoney(1234.5), '$1,234.50')
  assert.equal(formatDateShort('2026-09-15'), 'Sep 15')
})

test('an unusable locale falls back instead of throwing', () => {
  setLocale('not a locale')
  assert.equal(getLocale(), 'en-US')
  setLocale(undefined)
  assert.equal(getLocale(), 'en-US')
})

test('money, miles and numbers are written the way the locale writes them', () => {
  setLocale('de-DE')
  assert.match(formatMoney(1234.5), /^1\.234,50\s\$$/)
  assert.equal(formatMiles(1234.5), '1.234,5 mi')
  assert.equal(formatNumber(0.25, 3), '0,25')
  setLocale('en-GB')
  assert.equal(formatMoney(1234.5), 'US$1,234.50')
})

test('dates follow the locale, from an ISO date', () => {
  setLocale('de-DE')
  assert.equal(formatDateShort('2026-09-15'), '15. Sept.')
  assert.equal(formatMonthYear(2026, 3), 'März 2026')
  assert.equal(formatMonthName(3), 'März')
  assert.equal(formatDateLong(new Date(2026, 8, 15)), '15. September 2026')
  setLocale('en-US')
  assert.equal(formatDateLong(new Date(2026, 8, 15)), 'September 15, 2026')
})

test('a date given a locale outright ignores the current one', () => {
  setLocale('de-DE')
  assert.equal(formatMonthName(3, 'en-US'), 'March')
  assert.equal(formatMoney(5, 'en-US'), '$5.00')
})

test('times use the clock the locale uses', () => {
  const at = new Date(2026, 10, 9, 14, 11, 5).toISOString()
  assert.match(formatStamp(at), /2:11\sPM/)
  assert.match(formatClock(at), /2:11:05\sPM/)
  setLocale('de-DE')
  assert.match(formatStamp(at), /14:11/)
  assert.match(formatClock(at), /14:11:05/)
})

test('"Nov 3" in the relative time is the locale\'s too', () => {
  const now = Date.parse('2026-11-11T12:00:00')
  const then = new Date(2026, 10, 3, 9).toISOString()
  assert.equal(formatAgo(then, now), 'Nov 3')
  setLocale('de-DE')
  assert.equal(formatAgo(then, now), '3. Nov.')
})

test('a mileage rate shows the tenth of a cent the IRS sets, and only when there is one', () => {
  assert.equal(formatRate(0.7), '$0.70')
  assert.equal(formatRate(0.725), '$0.725')
  assert.equal(formatRatePerMile(0.67), '$0.67/mi')
  assert.equal(formatRate('x'), '$0.00')
})

test('the separators of a locale can be asked for', () => {
  assert.equal(decimalSeparator('en-US'), '.')
  assert.equal(decimalSeparator('de-DE'), ',')
  assert.equal(groupSeparator('de-DE'), '.')
})

// --- typing numbers ----------------------------------------------------------

test('where the point is a comma, a comma is the decimal point', () => {
  assert.equal(sanitizeNumeric('12,50', 'de-DE'), '12.50')
  assert.equal(
    sanitizeNumeric('1.234,50', 'de-DE'),
    '1234.50',
    'a "." beside a "," is a thousands mark',
  )
  assert.equal(sanitizeNumeric('1.234.567,5', 'fr-FR'), '1234567.5')
  assert.equal(sanitizeNumeric('€ 12,5', 'es-ES'), '12.5')
})

test('a "." typed on a comma-locale keyboard is still a decimal point, never a thousands mark', () => {
  assert.equal(sanitizeNumeric('0.725', 'de-DE'), '0.725')
  assert.equal(sanitizeNumeric('12.5', 'de-DE'), '12.5')
})

test('a trailing separator survives while typing, and a second one is dropped', () => {
  assert.equal(sanitizeNumeric('12,', 'de-DE'), '12.')
  assert.equal(sanitizeNumeric('12,5,5', 'de-DE'), '12.55')
})

test('where the point is a ".", commas are thousands marks, as before', () => {
  assert.equal(sanitizeNumeric('$1,234.50', 'en-US'), '1234.50')
  assert.equal(sanitizeNumeric('1,234', 'en-US'), '1234')
})

test("what is typed is shown with the locale's point, and sanitizing it again changes nothing", () => {
  for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
    for (const typed of ['12,50', '1.234,5', '0.725', '5,', '', '9']) {
      const clean = sanitizeNumeric(typed, locale)
      assert.equal(sanitizeNumeric(showDecimal(clean, locale), locale), clean, `${locale} ${typed}`)
    }
  }
  assert.equal(showDecimal('12.5', 'de-DE'), '12,5')
  assert.equal(showDecimal('12.5', 'en-US'), '12.5')
})

test('the field follows the current locale unless given one', () => {
  setLocale('de-DE')
  assert.equal(sanitizeNumeric('12,5'), '12.5')
})
