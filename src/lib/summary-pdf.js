import {
  formatDateLong,
  formatMiles,
  formatMoney,
  formatMonthName,
  formatNumber,
} from './format.js'
import { dollars, tripCents } from './money.js'
import { getLocale } from './locale.js'
import { excusedReceipt, receiptReason } from './receipts.js'
import { isMeal, MEAL_ON_TRAVEL, MEAL_WITH_ASSOCIATE } from './expense-details.js'

//
// The year-end summary as a PDF: a first page an owner or accountant can read
// at a glance (totals, categories with their usual Schedule C line, months,
// what to double-check), then the full itemised list. Drawn with pdf-lib,
// loaded only when a PDF is asked for — it's not something to ship to someone
// who is just logging a receipt.
//
// Text is set in a built-in font, which can only draw Western European
// characters; anything else (an emoji in a vendor name, say) is shown as "?"
// rather than failing the whole report. The Sheet has the originals.
//
// Dates and numbers follow the person's locale where that font can draw what
// the locale writes (German, French, Spanish and the like can; Arabic or
// Japanese month names can't), and otherwise fall back to US formats rather
// than printing question marks in a document that goes to an accountant. The
// words are English throughout.
//

const PAGE = { w: 612, h: 792 }
const MARGIN = 48
const CONTENT_W = PAGE.w - MARGIN * 2

// Some locales set numbers with a narrow no-break space or a thin space, which
// WinAnsi has no character for; an ordinary space reads the same.
const plainSpaces = (text) => String(text).replace(/[\u2007\u2008\u2009\u200a\u202f]/g, ' ')

// `preferred` if everything this report prints from it can be drawn, else en-US.
function drawableLocale(preferred, supported) {
  const sample = [
    ...Array.from({ length: 12 }, (_, i) => formatMonthName(i + 1, preferred)),
    formatDateLong(new Date(2026, 8, 15), preferred),
    formatMoney(1234567.89, preferred),
    formatNumber(1234.5, 1, preferred),
  ]
  const drawable = sample.every((s) =>
    Array.from(plainSpaces(s)).every((ch) => supported.has(ch.codePointAt(0))),
  )
  return drawable ? preferred : 'en-US'
}

export async function buildSummaryPdf({
  business,
  summary,
  items,
  generatedAt = new Date(),
  locale: preferredLocale = getLocale(),
}) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const ink = rgb(0.1, 0.12, 0.16)
  const muted = rgb(0.4, 0.43, 0.48)
  const accent = rgb(0.17, 0.31, 0.49)
  const line = rgb(0.85, 0.87, 0.9)
  const zebra = rgb(0.96, 0.97, 0.98)
  const warn = rgb(0.72, 0.42, 0.04)

  const supported = new Set(font.getCharacterSet())
  const safe = (text) =>
    Array.from(plainSpaces(String(text ?? '').normalize('NFC')), (ch) =>
      supported.has(ch.codePointAt(0)) ? ch : '?',
    ).join('')
  const locale = drawableLocale(preferredLocale, supported)
  const money = (cents) => formatMoney(dollars(cents), locale)
  const miles = (value) => formatMiles(value, locale)

  const width = (text, size, f = font) => f.widthOfTextAtSize(text, size)
  // Shortened with an ellipsis to fit, rather than running into the next column.
  function fit(text, size, max, f = font) {
    let t = safe(text)
    if (width(t, size, f) <= max) return t
    while (t.length > 1 && width(`${t}...`, size, f) > max) t = t.slice(0, -1)
    return `${t.trimEnd()}...`
  }
  // Words onto lines no wider than `max`.
  function wrap(text, size, max, f = font) {
    const lines = []
    let current = ''
    for (const word of safe(text).split(/\s+/)) {
      const next = current ? `${current} ${word}` : word
      if (width(next, size, f) <= max || !current) current = next
      else {
        lines.push(current)
        current = word
      }
    }
    if (current) lines.push(current)
    return lines
  }

  const title = `${summary.year} summary — ${business.name}`
  let page
  let y
  const pages = []
  const newPage = () => {
    page = doc.addPage([PAGE.w, PAGE.h])
    pages.push(page)
    y = PAGE.h - MARGIN
    return page
  }
  const text = (t, x, size, { f = font, color = ink, align = 'left', maxW } = {}) => {
    const s = maxW ? fit(t, size, maxW, f) : safe(t)
    const dx = align === 'right' ? -width(s, size, f) : 0
    page.drawText(s, { x: x + dx, y, size, font: f, color })
  }
  const rule = (color = line, weight = 0.6) =>
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE.w - MARGIN, y },
      thickness: weight,
      color,
    })
  const room = (needed) => {
    if (y - needed < MARGIN + 24) newPage()
  }
  const heading = (t) => {
    room(60)
    y -= 26
    text(t, MARGIN, 12, { f: bold, color: accent })
    y -= 7
    rule(accent, 1)
    y -= 4
  }

  // --- First page: title and the headline figures --------------------------
  newPage()
  page.drawRectangle({ x: 0, y: PAGE.h - 92, width: PAGE.w, height: 92, color: accent })
  y = PAGE.h - 46
  text(`${summary.year} business summary`, MARGIN, 22, { f: bold, color: rgb(1, 1, 1) })
  y -= 20
  text(business.name, MARGIN, 12, { color: rgb(0.86, 0.9, 0.96) })
  y = PAGE.h - 92 - 20
  text(
    `Prepared ${formatDateLong(generatedAt, locale)} from records logged in Bizlog.`,
    MARGIN,
    9,
    { color: muted },
  )

  y -= 30
  const tiles = [
    ['Expenses', money(summary.expenseCents), `${summary.expenseCount} entries`],
    [
      'Mileage',
      money(summary.mileage.cents),
      `${miles(summary.mileage.miles)} over ${summary.mileage.trips} ${summary.mileage.trips === 1 ? 'trip' : 'trips'}`,
    ],
    [
      'Together',
      money(summary.expenseCents + summary.mileage.cents),
      summary.deductibleExpenseCents !== summary.expenseCents
        ? `${money(summary.deductibleExpenseCents + summary.mileage.cents)} after the meals limit`
        : 'as recorded',
    ],
  ]
  const tileW = (CONTENT_W - 24) / 3
  tiles.forEach(([label, value, note], i) => {
    const x = MARGIN + i * (tileW + 12)
    page.drawRectangle({
      x,
      y: y - 58,
      width: tileW,
      height: 62,
      color: zebra,
      borderColor: line,
      borderWidth: 0.6,
    })
    const top = y
    y = top - 14
    text(label.toUpperCase(), x + 10, 7.5, { f: bold, color: muted })
    y = top - 34
    text(value, x + 10, 16, { f: bold })
    y = top - 49
    text(note, x + 10, 8, { color: muted, maxW: tileW - 20 })
    y = top
  })
  y -= 62

  // --- By category ---------------------------------------------------------
  heading('Expenses by category')
  const catCols = {
    line: MARGIN,
    name: MARGIN + 74,
    count: MARGIN + 300,
    spent: MARGIN + 390,
    ded: PAGE.w - MARGIN,
  }
  y -= 12
  text('Sched. C line', catCols.line, 8, { f: bold, color: muted })
  text('Category', catCols.name, 8, { f: bold, color: muted })
  text('Entries', catCols.count, 8, { f: bold, color: muted, align: 'right' })
  text('Spent', catCols.spent, 8, { f: bold, color: muted, align: 'right' })
  text('Deductible', catCols.ded, 8, { f: bold, color: muted, align: 'right' })
  y -= 5
  rule()
  summary.byCategory.forEach((row, i) => {
    room(20)
    y -= 15
    if (i % 2 === 1) {
      page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: 15, color: zebra })
    }
    text(row.line ?? '—', catCols.line + 4, 9.5, { color: muted })
    text(row.category, catCols.name, 9.5, { maxW: 210 })
    text(String(row.count), catCols.count, 9.5, { align: 'right' })
    text(money(row.cents), catCols.spent, 9.5, { align: 'right' })
    text(money(row.deductibleCents), catCols.ded, 9.5, { align: 'right' })
  })
  if (summary.byCategory.length === 0) {
    y -= 16
    text('No expenses were logged this year.', MARGIN + 4, 9.5, { color: muted })
  }
  y -= 7
  rule(ink, 0.8)
  y -= 14
  text('Total', catCols.name, 9.5, { f: bold })
  text(String(summary.expenseCount), catCols.count, 9.5, { f: bold, align: 'right' })
  text(money(summary.expenseCents), catCols.spent, 9.5, { f: bold, align: 'right' })
  text(money(summary.deductibleExpenseCents), catCols.ded, 9.5, { f: bold, align: 'right' })

  // --- By month ------------------------------------------------------------
  heading('By month')
  const monthCols = { name: MARGIN + 4, exp: MARGIN + 230, mil: MARGIN + 370, n: PAGE.w - MARGIN }
  y -= 12
  text('Month', monthCols.name, 8, { f: bold, color: muted })
  text('Expenses', monthCols.exp, 8, { f: bold, color: muted, align: 'right' })
  text('Mileage', monthCols.mil, 8, { f: bold, color: muted, align: 'right' })
  text('Entries', monthCols.n, 8, { f: bold, color: muted, align: 'right' })
  y -= 5
  rule()
  summary.byMonth.forEach((m, i) => {
    room(20)
    y -= 15
    if (i % 2 === 1) {
      page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: 15, color: zebra })
    }
    const empty = m.count === 0
    const c = empty ? muted : ink
    text(formatMonthName(m.month, locale), monthCols.name, 9.5, { color: c })
    text(empty ? '—' : money(m.expenseCents), monthCols.exp, 9.5, { color: c, align: 'right' })
    text(empty ? '—' : money(m.mileageCents), monthCols.mil, 9.5, { color: c, align: 'right' })
    text(empty ? '—' : String(m.count), monthCols.n, 9.5, { color: c, align: 'right' })
  })

  // --- Worth a second look -------------------------------------------------
  const notes = []
  if (summary.missingReceipts.count > 0) {
    const n = summary.missingReceipts.count
    notes.push(
      `${n} ${n === 1 ? 'expense' : 'expenses'} (${money(summary.missingReceipts.cents)}) ${n === 1 ? 'has' : 'have'} no receipt attached, though the IRS asks for one on lodging and on expenses of $75 or more.`,
    )
  }
  if (summary.excusedReceipts.count > 0) {
    const n = summary.excusedReceipts.count
    notes.push(
      `${n} ${n === 1 ? 'expense' : 'expenses'} (${money(summary.excusedReceipts.cents)}) ${n === 1 ? 'has' : 'have'} no receipt, with the reason given at the time; they are listed below.`,
    )
  }
  if (summary.gaps.total > 0) {
    const n = summary.gaps.total
    notes.push(
      `${n} ${n === 1 ? 'expense is' : 'expenses are'} missing something the IRS asks about: who a meal was with, a trip's destination and dates, or the details of a vehicle.`,
    )
  }
  const reportable = summary.contractors.payees.filter((p) => p.reportable)
  if (reportable.length > 0) {
    notes.push(
      `Contract labor paid to ${reportable.map((p) => `${p.payee || 'someone'} (${money(p.cents)})`).join(', ')}. Paying one contractor ${money(summary.contractors.thresholdCents)} or more in a year generally means a Form 1099-NEC, due January 31.`,
    )
  }
  if (summary.bigPurchases.length > 0) {
    notes.push(
      `${summary.bigPurchases.length} equipment ${summary.bigPurchases.length === 1 ? 'purchase is' : 'purchases are'} over $2,500; larger purchases are often depreciated or expensed under Section 179 rather than deducted outright.`,
    )
  }
  if (summary.gifts.over.length > 0) {
    notes.push(
      `Business gifts are deductible up to $25 per person per year; more than that was given to ${summary.gifts.over.map((g) => g.recipient).join(', ')}. The deductible figures count the first $25 each.`,
    )
  }
  if (summary.vehicleOverlap) {
    notes.push(
      `This year has both mileage trips and ${money(summary.vehicleOverlap.cents)} logged as Vehicle & gas. The standard mileage rate is in place of the actual cost of running the car (gas, repairs, insurance); parking and tolls are the exception. Worth confirming which method applies.`,
    )
  }
  if (notes.length > 0) {
    heading('Worth a second look')
    for (const note of notes) {
      const lines = wrap(note, 9.5, CONTENT_W - 14)
      room(lines.length * 13 + 8)
      y -= 14
      page.drawRectangle({
        x: MARGIN,
        y: y - (lines.length - 1) * 13 - 4,
        width: 3,
        height: lines.length * 13 + 1,
        color: warn,
      })
      for (const l of lines) {
        text(l, MARGIN + 12, 9.5)
        y -= 13
      }
      y += 13 - 6
    }
  }

  // --- Expenses that went without a receipt, and why ------------------------
  const excusedItems = items.filter((e) => excusedReceipt(e))
  if (excusedItems.length > 0) {
    heading('Expenses without a receipt')
    const SHOWN = 40
    for (const e of excusedItems.slice(0, SHOWN)) {
      const reasonLines = wrap(receiptReason(e), 8.5, CONTENT_W - 74)
      room(reasonLines.length * 11 + 22)
      y -= 15
      text(e.fields.date, MARGIN, 8.5, { color: muted })
      text(e.fields.vendor, MARGIN + 62, 8.5, { maxW: 280 })
      text(formatMoney(e.fields.amount, locale), PAGE.w - MARGIN, 8.5, { align: 'right' })
      for (const l of reasonLines) {
        y -= 11
        text(l, MARGIN + 62, 8.5, { color: muted })
      }
    }
    if (excusedItems.length > SHOWN) {
      y -= 15
      text(
        `and ${excusedItems.length - SHOWN} more — see the Receipt column below.`,
        MARGIN + 62,
        8.5,
        {
          color: muted,
        },
      )
    }
  }

  // --- Meals, and trips away from home -------------------------------------
  // What the IRS asks about each: who a business meal was with, and where and
  // when a trip was (see expense-details.js).
  const tripDetail = (f) =>
    [f.travelDestination, f.travelStart && f.travelEnd && `${f.travelStart} to ${f.travelEnd}`]
      .filter(Boolean)
      .join(', ')
  const mealItems = items.filter(
    (e) => e.type === 'expense' && (isMeal(e.fields.category) || tripDetail(e.fields) !== ''),
  )
  if (mealItems.length > 0) {
    heading('Meals and trips away from home')
    const SHOWN = 60
    for (const e of mealItems.slice(0, SHOWN)) {
      const f = e.fields
      const lines = []
      if (isMeal(f.category)) {
        lines.push(
          f.mealType === MEAL_WITH_ASSOCIATE
            ? `Business meal with: ${f.businessAssociates || '(not noted)'}`
            : f.mealType === MEAL_ON_TRAVEL
              ? 'Meal while away from home overnight'
              : 'Kind of meal not noted',
        )
      }
      if (tripDetail(f)) lines.push(`Trip: ${tripDetail(f)}`)
      room(lines.length * 11 + 22)
      y -= 15
      text(f.date, MARGIN, 8.5, { color: muted })
      text(`${f.vendor} (${f.category})`, MARGIN + 62, 8.5, { maxW: 280 })
      text(formatMoney(f.amount, locale), PAGE.w - MARGIN, 8.5, { align: 'right' })
      for (const l of lines.flatMap((line) => wrap(line, 8.5, CONTENT_W - 74))) {
        y -= 11
        text(l, MARGIN + 62, 8.5, { color: muted })
      }
    }
    if (mealItems.length > SHOWN) {
      y -= 15
      text(`and ${mealItems.length - SHOWN} more — see the entries below.`, MARGIN + 62, 8.5, {
        color: muted,
      })
    }
  }

  // --- Vehicles: Schedule C, Part IV ----------------------------------------
  // What the return asks about each vehicle (see vehicle-records.js), with the
  // business miles from the trips and a dash where a detail was never added.
  if (summary.vehicles.length > 0) {
    heading(`Vehicles — Schedule C, Part IV, ${summary.year}`)
    for (const v of summary.vehicles) {
      const p = v.partIV
      const dash = '—'
      const mileOrDash = (n) => (n === null || n === undefined ? dash : miles(n))
      const rows = [
        ['43', 'Placed in service for business', p?.placedInService || dash],
        ['44a', 'Business miles (from the trip log)', miles(v.miles)],
        ['44b', 'Commuting miles', mileOrDash(p?.commutingMiles)],
        ['44c', 'Other miles', mileOrDash(p?.otherMiles)],
        ['45', 'Available for personal use in off-duty hours', p?.availableOffDuty || dash],
        ['46', 'Another vehicle available for personal use', p?.otherVehicle || dash],
        ['47a', 'Evidence to support the deduction', p?.hasEvidence || dash],
        ['47b', 'Evidence is written', p?.evidenceWritten || dash],
      ]
      room(rows.length * 13 + 44)
      y -= 16
      text(v.vehicle || 'Vehicle', MARGIN + 4, 10, { f: bold })
      const detail = `${miles(v.miles)} of business driving over ${v.trips} ${v.trips === 1 ? 'trip' : 'trips'}${
        p?.totalMiles != null ? `; ${miles(p.totalMiles)} driven in all by the odometer` : ''
      }`
      text(detail, PAGE.w - MARGIN, 8.5, { color: muted, align: 'right' })
      for (const [line, label, value] of rows) {
        y -= 13
        text(line, MARGIN + 4, 8.5, { color: muted })
        text(label, MARGIN + 34, 9)
        text(value, PAGE.w - MARGIN, 9, { align: 'right', color: value === dash ? muted : ink })
      }
      y -= 4
    }
    const partIv = wrap(
      'The business miles come from the trips logged; the other figures are the ones entered for each vehicle, and a dash means a detail was never added. Whether the standard mileage rate applies, and what counts as commuting, are for you and your tax professional.',
      8.5,
      CONTENT_W - 14,
      font,
    )
    room(partIv.length * 11 + 8)
    for (const l of partIv) {
      y -= 11
      text(l, MARGIN + 4, 8.5, { color: muted })
    }
  }

  // --- The itemised list ---------------------------------------------------
  const cols = {
    date: MARGIN,
    what: MARGIN + 62,
    cat: MARGIN + 262,
    amt: MARGIN + 424,
    rcpt: MARGIN + 442,
    id: PAGE.w - MARGIN,
  }
  const itemHeader = () => {
    y -= 12
    text('Date', cols.date, 8, { f: bold, color: muted })
    text('Vendor / route', cols.what, 8, { f: bold, color: muted })
    text('Category', cols.cat, 8, { f: bold, color: muted })
    text('Amount', cols.amt, 8, { f: bold, color: muted, align: 'right' })
    text('Receipt', cols.rcpt, 8, { f: bold, color: muted })
    text('Entry ID', cols.id, 8, { f: bold, color: muted, align: 'right' })
    y -= 5
    rule()
  }
  newPage()
  text(`Every entry, ${summary.year}`, MARGIN, 12, { f: bold, color: accent })
  y -= 8
  rule(accent, 1)
  itemHeader()
  if (items.length === 0) {
    y -= 18
    text('Nothing was logged this year.', MARGIN + 4, 9.5, { color: muted })
  }
  items.forEach((e, i) => {
    if (y - 18 < MARGIN + 24) {
      newPage()
      itemHeader()
    }
    y -= 15
    if (i % 2 === 1) {
      page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: 15, color: zebra })
    }
    const isTrip = e.type === 'mileage'
    text(e.fields.date, cols.date, 8.5, { color: muted })
    text(isTrip ? `${e.fields.from} to ${e.fields.to}` : e.fields.vendor, cols.what, 8.5, {
      maxW: 194,
    })
    text(
      isTrip ? `Mileage, ${miles(e.fields.miles)}` : e.fields.category || 'Uncategorized',
      cols.cat,
      8.5,
      { maxW: 156 },
    )
    text(
      isTrip ? money(tripCents(e.fields)) : formatMoney(e.fields.amount, locale),
      cols.amt,
      8.5,
      {
        align: 'right',
      },
    )
    const has = e.hasEvidence || Boolean(e.evidenceUrl)
    const excused = !has && !isTrip && Boolean(receiptReason(e))
    text(has ? 'Yes' : isTrip ? '—' : excused ? 'Excused' : 'No', cols.rcpt, 8.5, {
      color: has || isTrip || excused ? ink : warn,
    })
    text(e.id ?? '', cols.id, 8, { color: muted, align: 'right' })
  })

  // --- Disclaimer, then a footer on every page -----------------------------
  room(70)
  y -= 26
  const fine =
    'Bizlog is a record-keeping tool, not tax advice. These figures are the entries as logged, grouped by category; they are not a determination of what is deductible, and the Schedule C lines are the usual place for each category, offered as a pointer for your tax professional. Receipts are filed in the business’s Google Drive folder, named with the same Entry ID shown here.'
  for (const l of wrap(fine, 7.5, CONTENT_W, font)) {
    text(l, MARGIN, 7.5, { color: muted })
    y -= 10
  }

  const total = pages.length
  pages.forEach((p, i) => {
    page = p
    y = MARGIN - 8
    text(title, MARGIN, 7.5, { color: muted, maxW: CONTENT_W - 80 })
    text(`Page ${i + 1} of ${total}`, PAGE.w - MARGIN, 7.5, { color: muted, align: 'right' })
  })

  doc.setTitle(title)
  doc.setProducer('Bizlog')
  doc.setCreator('Bizlog')
  doc.setCreationDate(generatedAt)
  return doc.save()
}
