import { createEffect, createSignal, ErrorBoundary, For, on, onCleanup, Show } from 'solid-js'
import ExpenseForm from './ExpenseForm.jsx'
import IncomeForm from './IncomeForm.jsx'
import TripForm from './TripForm.jsx'
import StatementImport from './StatementImport.jsx'
import TripImport from './TripImport.jsx'
import RepeatTrip from './RepeatTrip.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import CrashNotice from './CrashNotice.jsx'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import { activeBusiness, showToast } from '../lib/store.js'
import { catchUpWords, enabledModules } from '../lib/modules.js'
import { makeId } from '../lib/id.js'
import { compressImage } from '../lib/image.js'
import { canShowAsImage, formatBytes, MAX_FILE_BYTES } from '../lib/attachments.js'
import { findDuplicateFiles } from '../lib/duplicates.js'
import { knownEntries } from '../lib/known-entries.js'
import { formatDateShort, formatMiles, formatMoney } from '../lib/format.js'
import { canTakeReceipt, isReceiptCard, receiptMatches, withLine } from '../lib/pairing.js'
import CardReceipt from './CardReceipt.jsx'
import PairPicker from './PairPicker.jsx'
import MatchDialog from './MatchDialog.jsx'
import { attachReceipt } from '../lib/attach-receipt.js'
import { MAX_STATEMENT_BYTES } from '../lib/statement-csv.js'
import {
  alreadyLogged,
  cardFromFile,
  cardFromLine,
  cardFromRepeat,
  cardFromTrip,
  cardTitle,
  describeIntake,
  describeOrigin,
  historyFill,
  historyNote,
  isReceiptFile,
  isStatementFile,
  knownNames,
  nextCard,
  suggestForTrip,
  takenHere,
} from '../lib/catch-up.js'
import {
  addCards,
  clearCards,
  doneKeys,
  getCard,
  leftOutKeys,
  listCards,
  markDone,
  markLeftOut,
  queuedKeys,
  refreshCatchUpCount,
  removeCard,
  unmarkLeftOut,
} from '../lib/catch-up-store.js'
import { createCardSaver, pairStored, separateStored } from '../lib/catch-up-cards.js'

const touchFirst = () => window.matchMedia?.('(pointer: coarse)').matches ?? false

//
// Catch up: bringing in what wasn't logged at the time. A box of receipts, photos
// on a phone, a card or bank statement: each becomes a card on a list kept on
// this device, and the cards are finished one after another in the same forms as
// any other entry, which is what makes each one a normal entry with the same
// questions, receipts and checks. Nothing reaches the Sheet until a card is saved,
// the list survives closing the app, and a card can be put off or removed. A
// receipt and the statement line for the same purchase can be made one card, so
// it's logged once (see pairing.js).
//
// The entries made this way are dated for when the thing happened and logged as
// of today, which the Sheet shows (see lateness.js): nothing has to be declared.
//
// props: onLogged — called after each entry is saved, so the app can send it.
//
export default function CatchUp(props) {
  const business = activeBusiness
  const modules = () => enabledModules(business())

  const [cards, setCards] = createSignal(null) // null until the list has been read
  const [thumbs, setThumbs] = createSignal({})
  const [busy, setBusy] = createSignal(null) // { text } while files are being prepared
  const [statement, setStatement] = createSignal(null)
  const [open, setOpen] = createSignal(null) // the card whose form is open
  const [clearing, setClearing] = createSignal(false)

  // --- the list ----------------------------------------------------------------

  // Object URLs for the small previews, kept while the card and its file are the
  // same and let go of when they aren't (they aren't garbage-collected).
  let urls = new Map()
  function updateThumbs(list) {
    const next = new Map()
    for (const card of list) {
      const file = card.files?.find(canShowAsImage)
      if (!file) continue
      const key = `${card.id}:${file.name}:${file.size}`
      next.set(key, urls.get(key) ?? URL.createObjectURL(file))
    }
    for (const [key, url] of urls) if (!next.has(key)) URL.revokeObjectURL(url)
    urls = next
    setThumbs(
      Object.fromEntries(
        list.flatMap((card) => {
          const file = card.files?.find(canShowAsImage)
          return file ? [[card.id, next.get(`${card.id}:${file.name}:${file.size}`)]] : []
        }),
      ),
    )
  }
  onCleanup(() => {
    for (const url of urls.values()) URL.revokeObjectURL(url)
  })

  async function refresh() {
    const id = business()?.id
    if (!id) return setCards([])
    try {
      const list = await listCards(id)
      setCards(list)
      updateThumbs(list)
      await refreshCatchUpCount(id)
      return list
    } catch (err) {
      showToast(`Couldn’t read your Catch up list: ${err.message}`, 'error')
      setCards([])
      return []
    }
  }
  createEffect(on(() => business()?.id, refresh))

  const count = () => cards()?.length ?? 0

  // --- bringing receipts in -------------------------------------------------------

  async function addReceipts(fileList, { camera = false } = {}) {
    const picked = Array.from(fileList).sort((a, b) => a.lastModified - b.lastModified)
    if (picked.length === 0 || busy()) return
    const biz = business()
    const existing = (await listCards(biz.id)) ?? []
    const have = (o) =>
      existing.some(
        (c) =>
          c.origin?.type === 'file' &&
          c.origin.name === o.name &&
          c.origin.size === o.size &&
          c.origin.lastModified === o.lastModified,
      )
    let known = []
    try {
      known = await knownEntries(biz)
    } catch {
      // Not knowing what's attached already only means it isn't checked.
    }

    const tally = { added: 0, repeats: 0, attached: 0, tooBig: 0, notReceipts: 0 }
    const batch = []
    // Every card made in this pick, saved yet or not: what the next file is
    // compared with, along with the list as it was.
    const made = []
    let order = Math.max(0, ...existing.map((c) => c.order)) + 1
    const flush = async () => {
      if (batch.length === 0) return
      const chunk = batch.splice(0)
      try {
        await addCards(chunk)
        tally.added += chunk.length
      } catch (err) {
        tally.added += err.stored ?? 0
        throw err
      }
    }

    try {
      for (let i = 0; i < picked.length; i++) {
        const original = picked[i]
        setBusy({ text: `Preparing ${i + 1} of ${picked.length}…` })
        if (!isReceiptFile(original)) {
          tally.notReceipts++
          continue
        }
        if (have(original)) {
          tally.repeats++
          continue
        }
        const prepared = await compressImage(original)
        if (prepared.size > MAX_FILE_BYTES) {
          tally.tooBig++
          continue
        }
        // The same file picked again from somewhere else (a different modified
        // time, say) is the same receipt: it's held already, in the list or in
        // this pick.
        if ((await findDuplicateFiles([prepared], [...existing, ...made])).size > 0) {
          tally.repeats++
          continue
        }
        if ((await findDuplicateFiles([prepared], known)).size > 0) {
          tally.attached++
          continue
        }
        const card = cardFromFile({
          file: prepared,
          original,
          businessId: biz.id,
          id: makeId(),
          order: order++,
          now: new Date().toISOString(),
          camera,
        })
        batch.push(card)
        made.push(card)
        // Kept as it goes: a crash or a closed tab part-way through a big pick
        // loses at most the last few.
        if (batch.length >= 10) await flush()
      }
      await flush()
      showToast(
        describeIntake(tally, formatBytes(MAX_FILE_BYTES)),
        tally.added ? 'success' : 'error',
      )
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      setBusy(null)
      await refresh()
    }
  }

  function receiptsPicked(e, from) {
    // Copied before the input is reset: resetting empties the live list, and
    // without it choosing the same files again wouldn't fire a change.
    const files = Array.from(e.currentTarget.files || [])
    e.currentTarget.value = ''
    addReceipts(files, from)
  }

  // --- bringing a statement in ---------------------------------------------------------

  const [importContext, setImportContext] = createSignal(null)

  async function statementPicked(e) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (!file) return
    if (!isStatementFile(file)) {
      return showToast(
        `${file.name} isn’t a CSV file. Export the statement as CSV from your bank’s site.`,
        'error',
      )
    }
    if (file.size > MAX_STATEMENT_BYTES) {
      return showToast(
        `${file.name} is bigger than ${formatBytes(MAX_STATEMENT_BYTES)}. Export a shorter date range.`,
        'error',
      )
    }
    setBusy({ text: 'Reading the statement…' })
    try {
      const text = await file.text()
      const biz = business()
      let known = []
      try {
        known = await knownEntries(biz)
      } catch {
        // Lines just won't be checked against what's logged.
      }
      setImportContext({
        known,
        queued: await queuedKeys(biz.id),
        leftOut: await leftOutKeys(biz.id),
        done: await doneKeys(biz.id),
      })
      setStatement({ name: file.name, text })
    } catch (err) {
      showToast(`Couldn’t read ${file.name}: ${err.message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  async function addLines({ lines, leftOut, unmark, paymentId, statement: name }) {
    const biz = business()
    try {
      const existing = await listCards(biz.id)
      let order = Math.max(0, ...existing.map((c) => c.order)) + 1
      const now = new Date().toISOString()
      const fresh = lines.map((line) =>
        cardFromLine({
          line,
          businessId: biz.id,
          statement: name,
          paymentId,
          id: makeId(),
          order: order++,
          now,
        }),
      )
      await addCards(fresh)
      // Taken off "left out" now they're on the list; the others are remembered.
      await unmarkLeftOut(biz.id, unmark)
      await markLeftOut(biz.id, leftOut)
      showToast(
        fresh.length > 0
          ? `Added ${fresh.length} ${fresh.length === 1 ? 'line' : 'lines'} to your list`
          : `Left out ${leftOut.length} ${leftOut.length === 1 ? 'line' : 'lines'}`,
      )
    } catch (err) {
      showToast(err.message, 'error')
      await refresh()
      throw err
    }
    setStatement(null)
    await refresh()
  }

  // --- bringing trips in -------------------------------------------------------------------------

  const [tripLog, setTripLog] = createSignal(null)
  const [tripContext, setTripContext] = createSignal(null)
  const [repeating, setRepeating] = createSignal(null) // { known } while the repeat sheet is open

  // The cards on the list that are trips, shaped like logged entries so a trip
  // being brought in can be compared with them too (marked `listed`).
  const listedTrips = () =>
    (cards() ?? [])
      .filter((c) => c.kind === 'mileage')
      .map((c) => ({
        id: c.id,
        type: 'mileage',
        loggedAt: '',
        listed: true,
        fields: {
          date: c.data.date,
          from: c.data.from,
          to: c.data.to,
          miles: Number(c.data.miles) || 0,
        },
      }))

  async function tripLogPicked(e) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (!file) return
    if (!isStatementFile(file)) {
      return showToast(
        `${file.name} isn’t a CSV file. Export the trip log as CSV from your mileage app or spreadsheet.`,
        'error',
      )
    }
    if (file.size > MAX_STATEMENT_BYTES) {
      return showToast(
        `${file.name} is bigger than ${formatBytes(MAX_STATEMENT_BYTES)}. Export a shorter date range.`,
        'error',
      )
    }
    setBusy({ text: 'Reading the trip log…' })
    try {
      const text = await file.text()
      const biz = business()
      let known = []
      try {
        known = await knownEntries(biz)
      } catch {
        // Trips just won't be checked against what's logged.
      }
      setTripContext({
        known: [...known, ...listedTrips()],
        queued: await queuedKeys(biz.id),
        leftOut: await leftOutKeys(biz.id),
      })
      setTripLog({ name: file.name, text })
    } catch (err) {
      showToast(`Couldn’t read ${file.name}: ${err.message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  // Adds cards made by `make(order, now)` to the end of the list, and says so.
  async function addMade(make, noun) {
    const biz = business()
    const existing = await listCards(biz.id)
    const made = make(Math.max(0, ...existing.map((c) => c.order)) + 1, new Date().toISOString())
    await addCards(made)
    showToast(`Added ${made.length} ${made.length === 1 ? noun : `${noun}s`} to your list`)
    return made
  }

  async function addTrips({ trips, leftOut, unmark, name }) {
    const biz = business()
    try {
      if (trips.length > 0) {
        await addMade(
          (order, now) =>
            trips.map((trip, i) =>
              cardFromTrip({ trip, businessId: biz.id, name, id: makeId(), order: order + i, now }),
            ),
          'trip',
        )
      }
      await unmarkLeftOut(biz.id, unmark)
      await markLeftOut(biz.id, leftOut)
      if (trips.length === 0) {
        showToast(`Left out ${leftOut.length} ${leftOut.length === 1 ? 'trip' : 'trips'}`)
      }
    } catch (err) {
      showToast(err.message, 'error')
      await refresh()
      throw err
    }
    setTripLog(null)
    await refresh()
  }

  async function openRepeat() {
    let known = []
    try {
      known = await knownEntries(business())
    } catch {
      // Dates just won't be checked against what's logged.
    }
    setRepeating({ known: [...known, ...listedTrips()] })
  }

  async function addRepeats({ dates, template, label }) {
    const biz = business()
    try {
      await addMade(
        (order, now) =>
          dates.map((date, i) =>
            cardFromRepeat({
              date,
              template,
              label,
              businessId: biz.id,
              id: makeId(),
              order: order + i,
              now,
            }),
          ),
        'trip',
      )
    } catch (err) {
      showToast(err.message, 'error')
      await refresh()
      throw err
    }
    setRepeating(null)
    await refresh()
  }

  // --- finishing cards ----------------------------------------------------------------------

  // The history of a vendor fills in what the person has already said about it,
  // never over what's on the card. `filled` is what it put there.
  function withHistory(card, known) {
    const data = { ...card.data }
    if (card.kind === 'mileage') return withTripHistory(card, data, known)
    const found = historyFill(card.kind === 'income' ? data.payer : data.vendor, card.kind, known)
    const used = {}
    for (const [key, value] of Object.entries(found?.values ?? {})) {
      if (!data[key]) data[key] = used[key] = value
    }
    const filled = Object.keys(used).length > 0 ? { name: found.name, values: used } : null
    return { data, notes: [], filled }
  }

  // A route driven before is logged the way it was last time: what it was for, and in
  // which car.
  function withTripHistory(card, data, known) {
    const found = suggestForTrip({ from: data.from, to: data.to }, known)
    const notes = []
    if (!found) return { data, notes }
    const used = []
    if (!data.purpose && found.purpose) {
      data.purpose = found.purpose
      used.push('business purpose')
    }
    if (!data.vehicle && found.vehicle) {
      data.vehicle = found.vehicle
      used.push('vehicle')
    }
    if (used.length > 0) {
      notes.push(
        `Filled in from your earlier trip from ${found.entry.fields.from} to ${found.entry.fields.to}: ${used.join(', ')}. Change anything that’s different this time.`,
      )
    }
    return { data, notes }
  }

  // What the form is told before anything is typed: that this may be logged
  // already, or that a matched receipt and line disagree about the amount.
  function cardNotes(card, known) {
    const notes = []
    const statement = card.receipt && card.receipt.line.data.amount
    if (statement && Number(card.data.amount) !== Number(statement)) {
      notes.push(`The statement shows ${formatMoney(statement)}.`)
    }
    if (card.origin.type !== 'statement') return notes
    const [logged] = alreadyLogged(card, known)
    if (logged) {
      const f = logged.fields
      const name = (logged.type === 'income' ? f.payer : f.vendor) || 'no name'
      notes.push(
        `You may have logged this already: ${name}, ${formatDateShort(f.date)}, ${formatMoney(f.amount)}. If it’s the same one, remove this card.`,
      )
    }
    return notes
  }

  async function openCard(id) {
    const card = await getCard(id)
    if (!card) {
      await refresh()
      return
    }
    let known = []
    try {
      known = await knownEntries(business())
    } catch {
      // No history to draw on.
    }
    const { data, notes, filled } = withHistory(card, known)
    const remaining = count()
    const saver = createCardSaver(card, {
      onError: (err) => showToast(`Couldn’t keep what you entered: ${err.message}`, 'error'),
    })
    const others = (cards() ?? []).filter((c) => c.id !== card.id)
    const candidates = isReceiptCard(card)
      ? others.filter(canTakeReceipt)
      : canTakeReceipt(card)
        ? others.filter(isReceiptCard)
        : []
    const money = card.kind !== 'mileage'
    setOpen({
      card,
      prefill: { data, files: card.files ?? [] },
      catchUp: {
        title: remaining <= 1 ? 'Catch up · last one' : `Catch up · ${remaining} left`,
        saveLabel: remaining <= 1 ? 'Save' : 'Save and next',
        origin: describeOrigin({ ...card, data }),
        notes: [...notes, ...cardNotes(card, known)],
        removeNote: card.receipt
          ? 'The receipt matched to it comes off too; to keep that, separate them first. The line is remembered as left out.'
          : card.origin.type === 'statement'
            ? 'The line is remembered as left out, so importing this statement again won’t ask about it.'
            : card.origin.type === 'trips'
              ? 'The row is remembered as left out, so importing this log again won’t ask about it.'
              : '',
        takenHere: takenHere(card),
        saver,
        filled,
        // Handed to the forms rather than imported by them: they're loaded with
        // the app, and these are only needed here.
        Receipt: CardReceipt,
        Pairing: PairPicker,
        Match: MatchDialog,
        fillNote: historyNote,
        withLine,
        names: money ? knownNames(card.kind, known) : [],
        fill: money ? (name) => historyFill(name, card.kind, known, { exact: true }) : null,
        pair:
          candidates.length > 0
            ? {
                mode: isReceiptCard(card) ? 'line' : 'receipt',
                cards: candidates,
                thumbs: thumbs(),
                onPick: (other) => matchCards(card, other, saver),
              }
            : null,
        onSeparate: card.receipt ? () => unmatch(card, saver) : null,
        findMatch: (fields, files) => findMatch(card, fields, files),
        attach: (entry, files, fields) => attachReceipt(business(), entry, files, fields),
        // What was typed stays with the card. Not waited for: leaving shouldn't
        // hang on it.
        onKeep: (written) => written.then(refresh),
        onNotNow: (written) => notNow(card, written),
        onRemove: async () => {
          await saver.clear()
          const removed = await removeCard(card.id, { leftOut: true })
          await goOn(removed?.order ?? card.order)
        },
      },
    })
  }

  // --- one purchase, two cards ----------------------------------------------------

  // Chosen by hand from either card. The form stops writing first, so it can't
  // put the old card back over the merged one.
  async function matchCards(card, other, saver) {
    await saver.clear()
    const [receipt, line] = isReceiptCard(card) ? [card, other] : [other, card]
    try {
      const merged = await pairStored(receipt.id, line.id, { order: card.order })
      await refresh()
      if (merged) return openCard(merged.id)
      showToast('That card isn’t on your list any more', 'error')
    } catch (err) {
      showToast(`Couldn’t match them: ${err.message}`, 'error')
      await refresh()
    }
    return openCard(card.id)
  }

  async function unmatch(card, saver) {
    await saver.clear()
    try {
      const both = await separateStored(card.id)
      await refresh()
      // Back to whichever of the two was in this place.
      if (both) return openCard(both.receipt.order === card.order ? both.receipt.id : card.id)
    } catch (err) {
      showToast(`Couldn’t separate them: ${err.message}`, 'error')
      await refresh()
    }
    return openCard(card.id)
  }

  // What a receipt being saved looks like. Like the duplicate check, one that
  // fails is no check, and doesn't stand in the way of saving.
  async function findMatch(card, fields, files) {
    const fromReceipt = card.origin.type === 'file'
    if (card.kind !== 'expense' || files.length === 0) return null
    if (!fromReceipt && card.origin.type !== 'statement') return null
    try {
      const lines = fromReceipt ? await listCards(business().id) : []
      const entries = await knownEntries(business())
      return receiptMatches(fields, { lines, entries })[0] ?? null
    } catch (err) {
      console.warn('Matching check failed', err)
      return null
    }
  }

  // --- moving through the list --------------------------------------------------

  // After a card is done with (or passed over: `skipping`), on to the next, or
  // back to the list.
  async function goOn(afterOrder, skipping) {
    const list = await refresh()
    const next = nextCard(list, afterOrder)
    if (next && next.id !== skipping) return openCard(next.id)
    setOpen(null)
    if (!next) showToast('All caught up — nothing left on your list')
  }

  let moving = false
  async function notNow(card, written) {
    if (moving) return
    moving = true
    try {
      await written
      await goOn(card.order, card.id)
    } finally {
      moving = false
    }
  }

  // `taken` is a statement line's card that was saved as part of this one.
  async function logged(card, taken) {
    const biz = business()
    try {
      for (const done of [card, taken]) {
        if (!done) continue
        await removeCard(done.id)
        // Its line is remembered, whatever date or name the entry was given.
        if (done.origin.type === 'statement') await markDone(biz.id, done.origin.key)
      }
    } catch (err) {
      showToast(`Saved, but couldn’t update your Catch up list: ${err.message}`, 'error')
    }
    props.onLogged?.()
    await goOn(card.order)
  }

  function closeCard() {
    setOpen(null)
  }

  async function emptyList() {
    await clearCards(business().id)
    await refresh()
  }

  const first = () => cards()?.[0]
  const expensesOn = () => modules().includes('expenses')
  const moneyOn = () => expensesOn() || modules().includes('income')
  const mileageOn = () => modules().includes('mileage')
  // Catch up makes expenses, income and trips; a business that tracks none of them
  // has nothing for it to do.
  const available = () => moneyOn() || mileageOn()
  const words = () => catchUpWords(modules())

  return (
    <main class="catchup">
      <section class="card catchup-intro">
        <h2>Catch up on what you didn’t log at the time</h2>
        <p>
          Bring in a box of receipts, photos on your phone, a card or bank statement, or a mileage
          log. Each becomes a card to finish here, one after another. Nothing reaches your Sheet
          until you save it, and you can stop and come back whenever.
        </p>
        <Show when={expensesOn()}>
          <p>
            Have the receipts and the statement? Bring in both, and match each receipt with its line
            so the purchase is logged once.
          </p>
        </Show>
        <p class="hint">
          Entries made this way carry the date the thing happened and are logged as of today, and
          your Sheet shows both. That’s the honest record, and nothing needs declaring.
        </p>

        <Show when={!available()}>
          <p class="form-note" role="note">
            <Icon name="info" />
            <span>
              This business tracks none of what Catch up brings in (expenses, income and mileage).
              Turn one on in Configuration to use it.
            </span>
          </p>
        </Show>

        <Show when={moneyOn()}>
          <h3 class="catchup-group">Expenses and income</h3>
          <div
            class="att-sources"
            style={{ '--sources': expensesOn() ? (touchFirst() ? 3 : 2) : 1 }}
          >
            <Show when={expensesOn()}>
              <label class="att-source" classList={{ 'is-disabled': Boolean(busy()) }}>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  disabled={Boolean(busy())}
                  onChange={receiptsPicked}
                />
                <Icon name="image" />
                <span>Receipts &amp; photos</span>
              </label>
              <Show when={touchFirst()}>
                <label class="att-source" classList={{ 'is-disabled': Boolean(busy()) }}>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={Boolean(busy())}
                    onChange={(e) => receiptsPicked(e, { camera: true })}
                  />
                  <Icon name="camera" />
                  <span>Take a photo</span>
                </label>
              </Show>
            </Show>
            <label class="att-source" classList={{ 'is-disabled': Boolean(busy()) }}>
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                disabled={Boolean(busy())}
                onChange={statementPicked}
              />
              <Icon name="sheet" />
              <span>Statement (CSV)</span>
            </label>
          </div>
          <Show when={!expensesOn()}>
            <p class="hint">
              Receipts are for expenses, which this business doesn’t track; a statement’s deposits
              can still become income.
            </p>
          </Show>
        </Show>

        <Show when={mileageOn()}>
          <h3 class="catchup-group">Mileage</h3>
          <div class="att-sources" style={{ '--sources': 2 }}>
            <label class="att-source" classList={{ 'is-disabled': Boolean(busy()) }}>
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                disabled={Boolean(busy())}
                onChange={tripLogPicked}
              />
              <Icon name="trip" />
              <span>Trip log (CSV)</span>
            </label>
            <button
              type="button"
              class="att-source"
              disabled={Boolean(busy())}
              onClick={openRepeat}
            >
              <Icon name="plus" />
              <span>Repeat a trip</span>
            </button>
          </div>
          <p class="hint">
            A log from a mileage app or a spreadsheet, or a drive you made again and again.
          </p>
        </Show>

        <Show when={busy()}>
          <p class="hint" role="status">
            {busy().text}
          </p>
        </Show>
      </section>

      <Show when={cards() === null}>
        <div class="empty-state" role="status">
          <p>Loading…</p>
        </div>
      </Show>

      <Show when={count() > 0}>
        <section class="card catchup-list-card" aria-label="Your list">
          <div class="catchup-head">
            <h2>{count()} left to finish</h2>
            <button type="button" class="btn btn-primary" onClick={() => openCard(first().id)}>
              Start with the first
            </button>
          </div>
          <ul class="catchup-list">
            <For each={cards()}>
              {(card) => (
                <li>
                  <button type="button" class="catchup-row" onClick={() => openCard(card.id)}>
                    <span class="catchup-thumb" aria-hidden="true">
                      <Show
                        when={thumbs()[card.id]}
                        fallback={
                          <Icon
                            name={
                              card.files?.length
                                ? 'file'
                                : card.kind === 'income'
                                  ? 'income'
                                  : card.kind === 'mileage'
                                    ? 'trip'
                                    : 'expense'
                            }
                          />
                        }
                      >
                        <img src={thumbs()[card.id]} alt="" loading="lazy" decoding="async" />
                      </Show>
                    </span>
                    <span class="catchup-row-main">
                      <span class="catchup-row-title">{cardTitle(card)}</span>
                      <span class="catchup-row-sub">
                        {card.data.date ? formatDateShort(card.data.date) : 'No date yet'}
                        <Show when={card.kind === 'income'}>{' · Income'}</Show>
                        <Show when={card.receipt}>{' · With receipt'}</Show>
                        <Show when={card.origin.name && card.origin.type !== 'file'}>
                          {` · ${card.origin.name}`}
                        </Show>
                        <Show
                          when={card.origin.type === 'repeat'}
                        >{` · ${card.origin.label}`}</Show>
                      </span>
                    </span>
                    <Show when={card.kind !== 'mileage' && Number(card.data.amount) > 0}>
                      <span class="catchup-row-amount">{formatMoney(card.data.amount)}</span>
                    </Show>
                    <Show when={card.kind === 'mileage' && Number(card.data.miles) > 0}>
                      <span class="catchup-row-amount">{formatMiles(card.data.miles)}</span>
                    </Show>
                  </button>
                </li>
              )}
            </For>
          </ul>
          <button type="button" class="text-btn" onClick={() => setClearing(true)}>
            Empty the list…
          </button>
        </section>
      </Show>

      <Show when={cards() !== null && count() === 0 && !busy()}>
        <p class="hint catchup-empty">{words().empty}</p>
      </Show>

      <ErrorBoundary
        fallback={(err) => (
          <Sheet title="Something went wrong" onClose={closeCard}>
            <CrashNotice scope="form" error={err} onRetry={closeCard} />
          </Sheet>
        )}
      >
        <Show when={open()} keyed>
          {(current) => {
            const Form =
              current.card.kind === 'income'
                ? IncomeForm
                : current.card.kind === 'mileage'
                  ? TripForm
                  : ExpenseForm
            return (
              <Form
                business={business()}
                prefill={current.prefill}
                catchUp={current.catchUp}
                onClose={closeCard}
                onLogged={(taken) => logged(current.card, taken)}
              />
            )
          }}
        </Show>
      </ErrorBoundary>

      <Show when={statement() && importContext()}>
        <StatementImport
          statement={statement()}
          business={business()}
          modules={modules()}
          known={importContext().known}
          queued={importContext().queued}
          leftOut={importContext().leftOut}
          done={importContext().done}
          onAdd={addLines}
          onClose={() => setStatement(null)}
        />
      </Show>

      <Show when={tripLog() && tripContext()}>
        <TripImport
          file={tripLog()}
          known={tripContext().known}
          queued={tripContext().queued}
          leftOut={tripContext().leftOut}
          onAdd={addTrips}
          onClose={() => setTripLog(null)}
        />
      </Show>

      <Show when={repeating()}>
        <RepeatTrip
          known={repeating().known}
          onAdd={addRepeats}
          onClose={() => setRepeating(null)}
        />
      </Show>

      <Show when={clearing()}>
        <ConfirmDialog
          title="Empty your Catch up list?"
          tone="danger"
          confirmLabel={`Remove ${count()} ${count() === 1 ? 'card' : 'cards'}`}
          busyLabel="Removing…"
          onConfirm={emptyList}
          onClose={() => setClearing(false)}
        >
          <p>
            All {count()} {count() === 1 ? 'card' : 'cards'} come off the list, along with anything
            you’d typed into them and the receipt copies kept on this device for them.
          </p>
          <p>
            Nothing is deleted from your Sheet or Drive, entries you’ve already saved stay saved,
            and photos and files you picked stay where they came from. Statement lines that were on
            the list show as new again if you import their statement again; lines you left out
            before stay left out.
          </p>
          <Show when={cards()?.some(takenHere)}>
            <p>
              <strong>
                {cards().filter(takenHere).length === 1
                  ? 'One picture was taken with “Take a photo” and may not be saved anywhere else.'
                  : `${cards().filter(takenHere).length} pictures were taken with “Take a photo” and may not be saved anywhere else.`}
              </strong>
            </p>
          </Show>
        </ConfirmDialog>
      </Show>
    </main>
  )
}
