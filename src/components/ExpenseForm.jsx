import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import ChipGroup from './ChipGroup.jsx'
import AttachmentTray from './AttachmentTray.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import DuplicateDialog from './DuplicateDialog.jsx'
import DraftNotice from './DraftNotice.jsx'
import LateNote from './LateNote.jsx'
import CatchUpBanner from './CatchUpBanner.jsx'
import CatchUpActions from './CatchUpActions.jsx'
import NoReceiptReason from './NoReceiptReason.jsx'
import Icon from './Icon.jsx'
import SaveBar from './SaveBar.jsx'
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  PHONE_CATEGORY_ORDER,
  categoryTip,
} from '../lib/categories.js'
import { compact } from '../lib/media.js'
import { RULES, usd } from '../lib/rules.js'
import { figureText, formatMoney, todayISO } from '../lib/format.js'
import { anythingEntered, listInWords, missingBasics } from '../lib/completeness.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { filesDiffer, localFilesOf } from '../lib/entry-files.js'
import { entryEvidenceUrl, trashEvidence } from '../lib/evidence.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { online, showToast, state } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { createDraftSaver } from '../lib/drafts.js'
import { checkForDuplicates, knownEntries } from '../lib/known-entries.js'
import { historyLookup, historyNote, knownNames } from '../lib/vendor-history.js'
import { queueDelete, queueUpdate } from '../lib/pending-edits.js'
import { reasonFrom, receiptRule, stateFrom } from '../lib/receipts.js'
import { similarity } from '../lib/duplicates.js'
import {
  MEAL_TYPES,
  MEAL_WITH_ASSOCIATE,
  detailGaps,
  isGift,
  isMeal,
  tidyDetails,
  travelApplies,
  travelDatesBackwards,
} from '../lib/expense-details.js'

const LAST_PAYMENT_KEY = 'bizlog.lastPaymentMethod'

// Remembering the last payment method is a nicety. It must never stand
// between someone and saving an expense, so a storage that refuses is ignored.
function lastPaymentMethod() {
  try {
    return localStorage.getItem(LAST_PAYMENT_KEY)
  } catch {
    return null
  }
}

function rememberPaymentMethod(id) {
  try {
    localStorage.setItem(LAST_PAYMENT_KEY, id)
  } catch {
    // Not remembered; the next expense starts on the default.
  }
}

//
// Doubles as both the quick-capture form (no `entry` prop — the everyday
// path, offline-safe, goes through the local outbox) and the Ledger's
// edit form (`entry` provided — requires being online, writes straight
// to the existing Sheet row). Same fields, same validation, same
// component either way, so editing something never feels like a
// different, lesser-supported app bolted onto the side of the real one.
//
// A vendor logged before brings its category and how it was paid into a new
// entry, over where the chips start and never over a choice. Its business
// purpose is offered with a tap rather than filled in: that's this purchase's
// own record.
//
// A third way in is Catch up (see CatchUp.jsx), which brings in old receipts and
// statement lines one card at a time: `prefill` ({ data, files }, in the shape
// of a draft) is what the card starts with, and `catchUp` its context. Such a
// card keeps no draft of its own (what's typed is kept on the card), asks for a
// category and a date rather than assuming them, doesn't repeat the late-entry
// note on every card, and leaving it keeps what was typed on the list instead of
// asking whether to throw it away. Its receipt is shown at the top with the date
// up beside what else is read off it, a vendor logged before fills in the
// purpose too,
// and saving asks first when it looks like something on the statement or already
// logged (see pairing.js).
//
export default function ExpenseForm(props) {
  // Editing either a row already in the Sheet (`entry`, from the Ledger or
  // an entry that has synced) or an entry still waiting on this device
  // (`queued`).
  const isEdit = Boolean(props.entry || props.queued)
  // Once an entry's files are in Drive (a sync got that far and then
  // failed), replacing them here would leave the uploaded ones orphaned.
  const filesLocked = Boolean(props.queued?.evidenceUrl)
  // The files an entry still on this device already has, which the tray starts
  // out holding: having them there is not a change.
  const openedWith = props.queued && !filesLocked ? localFilesOf(props.queued) : []
  const initial = (props.entry ?? props.queued)?.fields

  // A new entry comes back as the person left it if the page was lost while
  // they were filling it in (see drafts.js); an edit starts from the entry.
  const catchUp = props.catchUp
  const [draft, setDraft] = createSignal(isEdit || props.prefill ? null : (props.draft ?? null))
  const d = (props.prefill ?? draft())?.data
  const saver = isEdit ? null : (catchUp?.saver ?? createDraftSaver(props.business.id, 'expense'))
  // A card that came with a receipt: the date is read off it with the rest.
  const dateFirst = Boolean(catchUp && props.prefill?.files?.length)

  // What the chips of a blank form start on, to tell a choice from a default.
  const blankPayment = lastPaymentMethod() || 'card'
  const blankCategory = catchUp ? '' : EXPENSE_CATEGORIES[0]
  const initialPaymentId = initial
    ? PAYMENT_METHODS.find((m) => m.label === initial.paymentMethod)?.id || 'card'
    : d?.paymentMethod || blankPayment

  const [amount, setAmount] = createSignal(initial ? figureText(initial.amount) : (d?.amount ?? ''))
  const [vendor, setVendor] = createSignal(initial?.vendor || d?.vendor || '')
  const [category, setCategory] = createSignal(initial?.category || d?.category || blankCategory)
  const [paymentMethod, setPaymentMethod] = createSignal(initialPaymentId)
  // Whether the category and how it was paid were said by the person (or, for
  // payment, by a statement), as against being where a new expense starts or
  // what history put there. A kept form from before these were noted counts
  // whatever it holds as said.
  const saidBefore = (key) =>
    d?.[`${key === 'category' ? key : 'payment'}Chosen`] ??
    (Boolean(d?.[key]) && catchUp?.filled?.values[key] !== d[key])
  const [categoryChosen, setCategoryChosen] = createSignal(saidBefore('category'))
  const [paymentChosen, setPaymentChosen] = createSignal(saidBefore('paymentMethod'))
  const chooseCategory = (name) => {
    setCategoryChosen(true)
    setCategory(name)
  }
  const choosePayment = (id) => {
    setPaymentChosen(true)
    setPaymentMethod(id)
  }
  // What history filled in, and for which vendor (see vendorTyped).
  const [fromHistory, setFromHistory] = createSignal(catchUp?.filled ?? d?.history ?? null)
  // The entries to learn from and suggest vendors from: a card brings them, a new
  // entry reads them as it opens, and an edit has no use for them.
  const [known, setKnown] = createSignal(catchUp?.known ?? [])
  const lookUp = createMemo(() => historyLookup('expense', known()))
  const vendorNames = createMemo(() => knownNames('expense', known()))
  let vendorWasTyped = false
  // What a save turned up that this looks like, the answer given (for one
  // amount and date), and the statement line it takes in.
  const [match, setMatch] = createSignal(null)
  let answered = null
  let takenLine = null
  const turnedDown = new Set()
  // A date nobody picked is "today", so a draft from yesterday doesn't carry
  // yesterday's date into an entry that is being logged now.
  const [dateTouched, setDateTouched] = createSignal(Boolean(d?.dateTouched))
  const [date, setDate] = createSignal(initial?.date || (d?.dateTouched ? d.date : todayISO()))
  const [description, setDescription] = createSignal(initial?.description || d?.description || '')
  const [notes, setNotes] = createSignal(initial?.notes || d?.notes || '')
  // What the IRS asks about a meal and about a trip (see expense-details.js): which kind
  // of meal, who it was with, and where and when the trip was.
  const [mealType, setMealType] = createSignal(initial?.mealType || d?.mealType || '')
  const [associates, setAssociates] = createSignal(
    initial?.businessAssociates || d?.businessAssociates || '',
  )
  const [destination, setDestination] = createSignal(
    initial?.travelDestination || d?.travelDestination || '',
  )
  const [travelStart, setTravelStart] = createSignal(initial?.travelStart || d?.travelStart || '')
  const [travelEnd, setTravelEnd] = createSignal(initial?.travelEnd || d?.travelEnd || '')
  // Why there's no receipt, when the person says so (see NoReceiptReason).
  const initialReason = stateFrom(initial?.noReceiptReason)
  const [excusing, setExcusing] = createSignal(Boolean(initial?.noReceiptReason || d?.excusing))
  const [reasonChoice, setReasonChoice] = createSignal(d?.reasonChoice ?? initialReason.choice)
  const [otherReason, setOtherReason] = createSignal(d?.otherReason ?? initialReason.other)
  const [files, setFiles] = createSignal([])
  // Remounts the tray for "Start over", which can't clear it from outside.
  const [trayKey, setTrayKey] = createSignal(0)
  const [attachBusy, setAttachBusy] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)
  // What an entry that looks like this one turned up (see askAboutDuplicates),
  // and whether the person has already said to go ahead regardless.
  const [duplicates, setDuplicates] = createSignal(null)
  const [dupAcknowledged, setDupAcknowledged] = createSignal(false)

  // An entry in the Sheet is changed from here only when the Sheet can be
  // reached; otherwise — or when the form was opened from this device's own
  // record rather than the Sheet's row (`entry.offline`) — the change is kept
  // and sent later (see pending-edits.js).
  const changeLater = () => Boolean(props.entry?.offline) || !(online() && state.signedIn)
  const ownId = () => props.entry?.id ?? (props.queued ? shortId(props.queued.id) : undefined)

  // What's saved as the reason: only while a receipt is still wanted and
  // missing. Attaching one, or lowering the amount below the line, makes it moot.
  const noReceiptReason = () =>
    receiptNeeded() && excusing() ? reasonFrom(reasonChoice(), otherReason()) : ''
  // The expense as the IRS-facing questions see it: only what applies to its
  // category is kept (see tidyDetails), and what's still unanswered is listed.
  const details = () =>
    tidyDetails({
      category: category(),
      mealType: mealType(),
      businessAssociates: associates(),
      travelDestination: destination(),
      travelStart: travelStart(),
      travelEnd: travelEnd(),
    })
  const gaps = () => detailGaps(details())
  // A sentence about the category worth knowing, when there is one (Meals and
  // Travel ask their own questions instead).
  const tip = () => (isMeal(category()) ? null : categoryTip(category(), date().slice(0, 4)))
  const datesBackwards = () => travelDatesBackwards(travelStart(), travelEnd())

  // Anything typed, attached or chosen. Nothing in particular is needed to
  // save — see completeness.js — only that the entry isn't blank.
  const started = () =>
    anythingEntered([
      amount(),
      vendor(),
      description(),
      notes(),
      reasonFrom(reasonChoice(), otherReason()),
      mealType(),
      associates(),
      destination(),
      travelStart(),
      travelEnd(),
      category() !== blankCategory,
      paymentMethod() !== blankPayment,
      dateTouched(),
      files().length > 0,
    ])

  // Why this can't be saved as it stands, or null. Only what would make the row
  // meaningless or self-contradictory: blank, undated, or a trip that ends
  // before it starts.
  const blocker = () => {
    if (!isEdit && !started()) {
      return 'Enter anything (an amount, a vendor, a photo) and you can save it. The rest can wait.'
    }
    if (date() === '') return 'Enter the date to save this.'
    if (travelApplies(details()) && datesBackwards()) {
      return 'The return date is before the date you left. Fix that to save.'
    }
    return null
  }
  const valid = () => blocker() === null

  // What could still be filled in, said beside a button that can be pressed.
  const later = () => {
    const missing = missingBasics({
      type: 'expense',
      fields: { amount: amount(), vendor: vendor(), category: category(), date: date() },
    })
    return missing.length > 0 && !isEdit
      ? `You can save now and add the ${listInWords(missing)} later.`
      : null
  }

  // Whether there's anything here that closing would throw away: something
  // typed or attached, or, when editing, anything changed. Not while saving or
  // deleting — by then it's being kept, or is going.
  const dirty = () => {
    if (saving() || deleting() || catchUp) return false
    if (!isEdit) return started()
    if (!filesLocked && filesDiffer(files(), openedWith)) return true
    const typed =
      amount() !== figureText(initial.amount) ||
      vendor() !== (initial?.vendor || '') ||
      description() !== (initial?.description || '') ||
      notes() !== (initial?.notes || '') ||
      noReceiptReason() !== (initial?.noReceiptReason || '') ||
      details().mealType !== (initial?.mealType || '') ||
      details().businessAssociates !== (initial?.businessAssociates || '') ||
      details().travelDestination !== (initial?.travelDestination || '') ||
      details().travelStart !== (initial?.travelStart || '') ||
      details().travelEnd !== (initial?.travelEnd || '')
    return (
      typed ||
      category() !== (initial.category || blankCategory) ||
      paymentMethod() !== initialPaymentId ||
      date() !== initial.date
    )
  }

  // Whether the IRS's receipt rule applies to what's typed so far, and nothing
  // is attached to meet it. A prompt, never a blocker: the receipt can come later.
  const hasAttachment = () =>
    files().length > 0 ||
    Boolean(props.entry?.hasEvidence || props.entry?.evidenceUrl || props.queued?.evidenceUrl)
  const receiptNeeded = () =>
    hasAttachment()
      ? null
      : receiptRule({
          vendor: vendor(),
          description: description(),
          notes: notes(),
          amount: amount(),
        })

  // What's typed is kept on this device as it goes (see drafts.js).
  const snapshot = () => ({
    data: {
      amount: amount(),
      vendor: vendor(),
      category: category(),
      categoryChosen: categoryChosen(),
      // On a card, only one that something said, so that history and a matched
      // statement line can still fill it next time.
      paymentMethod: catchUp && !paymentChosen() ? '' : paymentMethod(),
      paymentChosen: paymentChosen(),
      history: fromHistory(),
      date: date(),
      dateTouched: dateTouched(),
      description: description(),
      notes: notes(),
      mealType: mealType(),
      businessAssociates: associates(),
      travelDestination: destination(),
      travelStart: travelStart(),
      travelEnd: travelEnd(),
      excusing: excusing(),
      reasonChoice: reasonChoice(),
      otherReason: otherReason(),
    },
    files: files(),
    empty: !started(),
  })
  if (saver) {
    createEffect(() => {
      const next = snapshot()
      if (!saving()) saver.save(next)
    })
    // The last chance to write before a phone may discard the page.
    const flush = () => document.visibilityState !== 'visible' && saver.flush()
    onMount(() => {
      document.addEventListener('visibilitychange', flush)
      window.addEventListener('pagehide', saver.flush)
    })
    onCleanup(() => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', saver.flush)
      saver.flush()
    })
  }

  // Back to a blank form, keeping nothing.
  async function startOver() {
    await saver.clear()
    saver.resume()
    setDraft(null)
    setAmount('')
    setVendor('')
    setCategory(EXPENSE_CATEGORIES[0])
    setCategoryChosen(false)
    setFromHistory(null)
    setPaymentChosen(false)
    setPaymentMethod(lastPaymentMethod() || 'card')
    setDateTouched(false)
    setDate(todayISO())
    setDescription('')
    setNotes('')
    setMealType('')
    setAssociates('')
    setDestination('')
    setTravelStart('')
    setTravelEnd('')
    setExcusing(false)
    setReasonChoice('')
    setOtherReason('')
    setFiles([])
    setTrayKey((k) => k + 1)
  }

  // A Catch up card keeps what was typed (see CatchUp.jsx): it was never going to
  // be thrown away by leaving. Resolves once it's written.
  function keepCard() {
    saver.save(snapshot())
    return saver.flush()
  }

  // Closing is only ever reached once the person has chosen to throw away
  // what's in the form (or there's nothing in it): the draft goes too.
  function close() {
    if (!catchUp) saver?.clear()
    else if (!saving()) catchUp.onKeep(keepCard())
    props.onClose()
  }

  const notNow = () => {
    if (!saving()) catchUp.onNotNow(keepCard())
  }

  async function pickPair(card) {
    // A file still being prepared isn't kept yet.
    if (saving() || attachBusy()) return
    await keepCard()
    await catchUp.pair.onPick(card)
  }

  async function separate() {
    if (saving() || attachBusy()) return
    await keepCard()
    await catchUp.onSeparate()
  }

  // A vendor logged before brings its category and how it was paid, unless those
  // have been chosen; a card gets the purpose too, if it has none. They're taken
  // back if the name turns out to be someone else's.
  function vendorTyped(value) {
    setVendor(value)
    vendorWasTyped = true
    if (isEdit) return
    const found = lookUp()(value)
    const before = fromHistory()
    if (before && !found && similarity(value, before.name) >= 0.85) return
    if (before?.values.category && !categoryChosen()) setCategory(blankCategory)
    if (before?.values.paymentMethod && !paymentChosen()) setPaymentMethod(blankPayment)
    if (before?.values.description === description()) setDescription('')
    const used = {}
    const { category: was, paymentMethod: paid, description: why } = found?.values ?? {}
    if (was && !categoryChosen()) setCategory((used.category = was))
    if (paid && !paymentChosen()) setPaymentMethod((used.paymentMethod = paid))
    if (why && catchUp && description().trim() === '') setDescription((used.description = why))
    setFromHistory(Object.keys(used).length > 0 ? { name: found.name, values: used } : null)
  }

  // Last time's purpose, on a new entry that has none: offered, not filled in.
  const purposeBefore = () =>
    !catchUp && description().trim() === '' ? lookUp()(vendor())?.values.description : null

  onMount(() => {
    if (isEdit || catchUp) return
    knownEntries(props.business)
      .then((entries) => {
        setKnown(entries)
        // A name typed before they were read is filled in now.
        if (vendorWasTyped) vendorTyped(vendor())
      })
      // Without them there are no suggestions, and nothing else changes.
      .catch((err) => console.warn('Couldn’t read earlier entries', err))
  })

  // Date, vendor or amount changed from how the entry was opened — the only
  // edits that could make it a double of something else.
  const keyFieldsChanged = (fields) =>
    !initial ||
    fields.vendor !== (initial.vendor || '') ||
    fields.date !== initial.date ||
    Number(fields.amount) !== Number(initial.amount)

  // True if something looks like this entry and the person should be asked.
  async function askAboutDuplicates(fields) {
    if (dupAcknowledged() || !keyFieldsChanged(fields)) return false
    const found = (
      await checkForDuplicates(
        props.business,
        { type: 'expense', fields },
        { files: files(), excludeId: ownId() },
      )
    ).filter((m) => !turnedDown.has(m.entry.id))
    if (found.length === 0) return false
    setDuplicates(found)
    return true
  }

  // Nothing was saved, and the form still holds everything entered. Say so,
  // and why, rather than leaving "Saving…" on screen — a new entry is the one
  // thing that must never be lost without a word.
  function saveFailed(err) {
    setSaving(false)
    showToast(
      `Couldn't save this on your device — ${err?.message || err}. What you entered is still here; nothing was lost.`,
      'error',
    )
  }

  async function handleSave() {
    if (!valid() || saving()) return
    setSaving(true)
    let fields = {
      date: date(),
      vendor: vendor().trim(),
      amount: amount(),
      category: category(),
      paymentMethod:
        PAYMENT_METHODS.find((m) => m.id === paymentMethod())?.label || paymentMethod(),
      description: description().trim(),
      notes: notes().trim(),
      noReceiptReason: noReceiptReason(),
      ...details(),
    }

    // The same purchase as a statement line, or as something logged without a
    // receipt? Asked once for an amount and date.
    const asked = `${fields.amount}|${fields.date}`
    if (catchUp?.findMatch && answered !== asked) {
      takenLine = null
      const found = await catchUp.findMatch(fields, files())
      if (found) {
        setMatch({ ...found, asked, fields })
        setSaving(false)
        return
      }
    }
    if (takenLine) fields = catchUp.withLine(fields, takenLine, { paymentChosen: paymentChosen() })

    if (await askAboutDuplicates(fields)) {
      setSaving(false)
      return
    }

    if (isEdit) {
      try {
        if (props.queued) {
          await updateQueuedEntry(props.queued.id, {
            fields,
            files: filesLocked ? undefined : files(),
          })
          showToast('Expense updated')
          props.onSaved()
        } else if (changeLater()) {
          const queued = await queueUpdate({
            businessId: props.business.id,
            entry: props.entry,
            fields,
            files: files(),
          })
          showToast(
            queued
              ? 'Saved on this device — your Sheet is updated when you’re back online'
              : 'Back as it was — nothing to send',
          )
          props.onSaved({
            fields,
            queued: true,
            filesAdded: files().length > 0,
            files: files(),
          })
        } else {
          const saved = await updateLedgerEntry(props.business, props.entry, fields, files())
          showToast('Expense updated')
          props.onSaved({
            fields,
            evidenceUrl: saved.evidenceUrl,
            filesAdded: files().length > 0,
            files: files(),
          })
        }
      } catch (err) {
        showToast(`Couldn't save changes: ${err.message}`, 'error')
      }
      setSaving(false)
      return
    }

    try {
      await enqueueEntry({ businessId: props.business.id, type: 'expense', fields, files: files() })
    } catch (err) {
      saveFailed(err)
      return
    }
    await saver?.clear()
    rememberPaymentMethod(paymentMethod())
    const missing = missingBasics({ type: 'expense', fields })
    showToast(
      missing.length > 0
        ? `Saved — add the ${listInWords(missing)} whenever you like`
        : `Logged ${formatMoney(amount())} · ${vendor()}`,
    )
    // A card stays held until the next one replaces it, so a second tap can't
    // log it twice.
    if (!catchUp) setSaving(false)
    props.onLogged(takenLine)
  }

  // Yes, it's the line on the statement: saved as one, with what the line adds.
  function samePurchase() {
    takenLine = match().card
    answered = match().asked
    handleSave()
  }

  // Not the same: save as it stands, without asking again.
  function notTheSame() {
    const found = match()
    answered = found.asked
    if (found.type === 'entry') turnedDown.add(found.entry.id)
    handleSave()
  }

  // The receipt goes onto the entry that's there, and no new one is made.
  async function addToEntry() {
    const { entry, fields } = match()
    setSaving(true)
    let how
    try {
      how = await catchUp.attach(entry, files(), fields)
    } catch (err) {
      setSaving(false)
      throw err
    }
    await saver.clear()
    showToast(
      how === 'unsent'
        ? 'Receipt added to the entry that’s waiting to send'
        : 'Receipt added — it goes to your Sheet with the next sync',
    )
    props.onLogged()
  }

  // Where this entry's files are in Drive, if they've got that far.
  const driveLink = () =>
    props.queued ? entryEvidenceUrl(props.queued) : props.entry?.evidenceUrl || null

  // Runs inside the confirmation, which shows whatever it throws.
  async function performDelete({ trashFiles }) {
    setDeleting(true)
    let queued = false
    try {
      if (props.queued) {
        // Files already in Drive (an upload that got further than the row)
        // go first, so a failure leaves the entry there to try again.
        if (trashFiles)
          await trashEvidence(props.business, { type: 'expense', evidenceUrl: driveLink() })
        await deleteQueuedEntry(props.queued.id)
      } else if (changeLater()) {
        await queueDelete({ businessId: props.business.id, entry: props.entry, trashFiles })
        queued = true
      } else {
        await deleteLedgerEntry(props.business, props.entry, { trashFiles })
      }
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
    showToast(
      queued
        ? 'Marked for deletion — it’s removed from your Sheet when you’re back online'
        : trashFiles
          ? 'Expense deleted — its files are in the Drive trash'
          : 'Expense deleted',
    )
    props.onDeleted({ queued })
  }

  // Drawn in one of two places: with the amount and vendor on a card that came
  // with a receipt, further down otherwise.
  const dateField = () => (
    <>
      <div class="field">
        <FieldLabel
          for="expense-date"
          hint={
            <InfoHint title="the date" href="https://www.irs.gov/publications/p463">
              The day the expense happened. When you logged it is stamped separately, because the
              IRS wants records made at or near the time, not reconstructed later.
            </InfoHint>
          }
        >
          Date
        </FieldLabel>
        <input
          id="expense-date"
          type="date"
          value={date()}
          onInput={(e) => {
            setDateTouched(true)
            setDate(e.target.value)
          }}
        />
      </div>
      <Show when={date() === ''}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>Enter the date to save this.</span>
        </p>
      </Show>
    </>
  )

  return (
    <Sheet
      title={
        catchUp
          ? catchUp.title
          : isEdit
            ? `Edit expense · ${props.business.name}`
            : `Log expense · ${props.business.name}`
      }
      dirty={dirty()}
      onClose={close}
    >
      <Show when={draft()}>
        <DraftNotice
          updatedAt={draft().updatedAt}
          filesDropped={draft().filesDropped}
          onStartOver={startOver}
        />
      </Show>
      <Show when={catchUp}>
        <CatchUpBanner catchUp={{ ...catchUp, onSeparate: catchUp.onSeparate && separate }} />
        <catchUp.Receipt files={files()} />
        <Show when={catchUp.pair}>
          <catchUp.Pairing
            pair={{ ...catchUp.pair, onPick: pickPair }}
            amount={amount()}
            date={date()}
          />
        </Show>
      </Show>
      <NumberField
        id="expense-amount"
        label="Amount"
        prefix="$"
        decimals={2}
        large
        placeholder="0.00"
        value={amount()}
        onInput={setAmount}
        autofocus={!isEdit && !d?.amount && !dateFirst}
        hint={
          <InfoHint
            title="what to enter as the amount"
            href="https://www.irs.gov/businesses/small-businesses-self-employed/recordkeeping"
          >
            Enter the business part. If an expense is partly personal — a phone plan, a trip with
            family — log only the business share and say in Notes how you worked it out. Tax, tip
            and shipping are part of the cost.
          </InfoHint>
        }
      />

      <div class="field">
        <FieldLabel
          for="expense-vendor"
          hint={
            <InfoHint title="vendor or payee" href="https://www.irs.gov/publications/p463">
              The IRS asks for where an expense was: the name of the place or seller. For a private
              sale, the person’s name or the marketplace is enough.
            </InfoHint>
          }
        >
          Vendor / payee
        </FieldLabel>
        <input
          id="expense-vendor"
          type="text"
          placeholder="e.g. office supply store, or a private seller"
          list={vendorNames().length > 0 && !isEdit ? 'expense-vendors' : undefined}
          value={vendor()}
          onInput={(e) => vendorTyped(e.target.value)}
        />
        <Show when={vendorNames().length > 0 && !isEdit}>
          <datalist id="expense-vendors">
            <For each={vendorNames()}>{(name) => <option value={name} />}</For>
          </datalist>
        </Show>
      </div>
      <Show when={fromHistory()}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>{historyNote(fromHistory())}</span>
        </p>
      </Show>
      <Show when={dateFirst}>{dateField()}</Show>

      <ChipGroup
        label="Category"
        options={compact() ? PHONE_CATEGORY_ORDER : EXPENSE_CATEGORIES}
        value={category()}
        onChange={chooseCategory}
        fill
        hint={
          <InfoHint title="expense categories" href="https://www.irs.gov/instructions/i1040sc">
            These mirror the expense categories on Schedule C (Form 1040), Part II — the form most
            sole proprietors use to report business expenses.
          </InfoHint>
        }
      />
      <Show when={category() === ''}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>No category chosen. Pick one now, or save and choose it later.</span>
        </p>
      </Show>
      <Show when={tip()}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            {tip().text}{' '}
            <a href={tip().href} target="_blank" rel="noopener noreferrer">
              Learn more
            </a>
          </span>
        </p>
      </Show>

      <Show when={isGift(category())}>
        <div class="detail-group">
          <div class="field">
            <FieldLabel
              for="expense-gift-recipient"
              hint={
                <InfoHint title="records for gifts" href="https://www.irs.gov/publications/p463">
                  For a business gift the IRS asks for what it cost, the date, what it was, why you
                  gave it, and who it was for. Only {usd(RULES.giftLimitCents.value)} per person per
                  year is deductible, so who matters: Bizlog adds up each person’s gifts and counts
                  the first {usd(RULES.giftLimitCents.value)}.
                </InfoHint>
              }
            >
              Who was it for, and what was it?
            </FieldLabel>
            <input
              id="expense-gift-recipient"
              type="text"
              placeholder="e.g. Jane Park, a client — a gift basket"
              value={associates()}
              onInput={(e) => setAssociates(e.target.value)}
            />
          </div>
        </div>
      </Show>

      <Show when={isMeal(category())}>
        <div class="detail-group">
          <ChipGroup
            label="What kind of meal?"
            options={MEAL_TYPES}
            value={mealType()}
            onChange={setMealType}
            hint={
              <InfoHint title="deductible meals" href="https://www.irs.gov/publications/p463">
                A business meal is deductible at 50% (tax and tip included) in two situations: you
                (or someone who works for you) were there with a business associate — a customer,
                client, supplier, employee, partner or adviser, current or prospective — or it was
                your own meal on a business trip that took you away from home overnight. A meal you
                eat alone near home isn’t deductible, however long the day, and neither is
                entertainment (tickets, golf, a night out). Lavish meals aren’t either.
              </InfoHint>
            }
          />
          <Show when={mealType() === MEAL_WITH_ASSOCIATE}>
            <div class="field">
              <FieldLabel
                for="expense-associates"
                hint={
                  <InfoHint
                    title="who the meal was with"
                    href="https://www.law.cornell.edu/cfr/text/26/1.274-12"
                  >
                    To deduct a business meal you must be able to show it was with a business
                    associate: someone you could reasonably expect to do business with, now or
                    later. Their name and how they relate to your business is enough. A restaurant
                    receipt should also show the number of people served.
                  </InfoHint>
                }
              >
                Who was it with?
              </FieldLabel>
              <input
                id="expense-associates"
                type="text"
                placeholder="e.g. Jane Park, a client"
                value={associates()}
                onInput={(e) => setAssociates(e.target.value)}
              />
            </div>
          </Show>
          <Show when={!mealType()}>
            <p class="form-note" role="note">
              <Icon name="info" />
              <span>A meal you eat alone near home isn’t deductible, even in a work day.</span>
            </p>
          </Show>
        </div>
      </Show>

      <Show when={travelApplies(details())}>
        <div class="detail-group">
          <div class="field">
            <FieldLabel
              for="expense-destination"
              hint={
                <InfoHint
                  title="records for travel away from home"
                  href="https://www.irs.gov/publications/p463"
                >
                  For travel, keep where you went (a city or area), the dates you left and returned,
                  and why. “Away from home” means overnight, in a place that isn’t your regular
                  place of business; a trip that lasts more than a year isn’t deductible. Lodging
                  needs a receipt whatever it cost.
                </InfoHint>
              }
            >
              Trip to
            </FieldLabel>
            <input
              id="expense-destination"
              type="text"
              placeholder="e.g. Denver, CO"
              value={destination()}
              onInput={(e) => setDestination(e.target.value)}
            />
          </div>
          <div class="field-row">
            <div class="field">
              <FieldLabel for="expense-travel-start">Left</FieldLabel>
              <input
                id="expense-travel-start"
                type="date"
                value={travelStart()}
                onInput={(e) => setTravelStart(e.target.value)}
              />
            </div>
            <div class="field">
              <FieldLabel for="expense-travel-end">Returned</FieldLabel>
              <input
                id="expense-travel-end"
                type="date"
                value={travelEnd()}
                onInput={(e) => setTravelEnd(e.target.value)}
              />
            </div>
          </div>
          <Show when={datesBackwards()}>
            <p class="field-error" role="alert">
              The return date can’t be before the date you left.
            </p>
          </Show>
        </div>
      </Show>

      <ChipGroup
        label="Paid with"
        options={PAYMENT_METHODS}
        value={paymentMethod()}
        onChange={choosePayment}
        fill
        hint={
          <InfoHint
            title="paying for the business"
            href="https://www.irs.gov/businesses/small-businesses-self-employed/recordkeeping"
          >
            The IRS suggests keeping business and personal spending apart. A card or account used
            only for the business is the easiest way: its statements back up your records and show
            what was business. A statement alone doesn’t prove an expense’s purpose, so keep the
            receipt too.
          </InfoHint>
        }
      />

      <Show when={!dateFirst}>{dateField()}</Show>
      <Show when={!initial && !catchUp}>
        <LateNote date={date()} evidence="a receipt, a card statement or an order confirmation" />
      </Show>

      <div class="field">
        <FieldLabel
          for="expense-purpose"
          hint={
            <InfoHint title="business purpose" href="https://www.irs.gov/taxtopics/tc305">
              The IRS expects the business purpose documented at or near the time of the expense,
              not reconstructed later from memory. A short, specific phrase is enough.
            </InfoHint>
          }
        >
          Business purpose
        </FieldLabel>
        <input
          id="expense-purpose"
          type="text"
          placeholder="e.g. materials for a client job"
          value={description()}
          onInput={(e) => setDescription(e.target.value)}
        />
      </div>
      <Show when={purposeBefore()}>
        <button
          type="button"
          class="text-btn purpose-before"
          onClick={() => setDescription(purposeBefore())}
        >
          Same as last time: “{purposeBefore()}”
        </button>
      </Show>
      <Show when={catchUp && description().trim() === ''}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            A statement or receipt shows that you paid, not what for. The IRS asks for the business
            purpose, and a few words is enough.
          </span>
        </p>
      </Show>

      <Show
        when={!filesLocked}
        fallback={
          <p class="att-hint">
            This entry's files are already uploaded to Drive — change them once it has synced.
          </p>
        }
      >
        <For each={[trayKey()]}>
          {() => (
            <AttachmentTray
              label="Receipt / evidence"
              onChange={setFiles}
              onBusyChange={setAttachBusy}
              existingUrl={props.entry?.evidenceUrl}
              initialFiles={
                props.queued ? localFilesOf(props.queued) : (props.prefill ?? draft())?.files
              }
              hint={
                <InfoHint title="receipt requirements" href="https://www.irs.gov/publications/p463">
                  Documentary evidence (a receipt) is required for lodging of any amount, and for
                  other expenses of {usd(RULES.receiptThresholdCents.value)} or more. Below that, a
                  contemporaneous note is generally sufficient on its own — but a photo helps most
                  exactly where a formal receipt is least likely: cash or private-party purchases.
                </InfoHint>
              }
            />
          )}
        </For>
      </Show>

      <Show when={receiptNeeded()}>
        <NoReceiptReason
          rule={receiptNeeded()}
          excusing={excusing()}
          choice={reasonChoice()}
          other={otherReason()}
          onExcusing={setExcusing}
          given={noReceiptReason() !== ''}
          onChoice={setReasonChoice}
          onOther={setOtherReason}
        />
      </Show>

      <Show when={props.entry?.offline && props.entry.hasEvidence && !props.entry.evidenceUrl}>
        <p class="att-hint">
          This entry has files in Drive, which can’t be shown offline. Files you add here are put
          with them.
        </p>
      </Show>

      <div class="field">
        <FieldLabel for="expense-notes">Notes (optional)</FieldLabel>
        <input
          id="expense-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={gaps().length > 0}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            You can save without it, but the record is stronger with it.{' '}
            {gaps()
              .map((g) => g.message)
              .join(' ')}
          </span>
        </p>
      </Show>

      <SaveBar
        secondary={catchUp && { label: 'Not now', onClick: notNow }}
        blocker={blocker()}
        later={later()}
        busy={saving() || attachBusy()}
        onSave={handleSave}
        label={
          saving()
            ? 'Saving…'
            : attachBusy()
              ? 'Preparing files…'
              : isEdit
                ? 'Save changes'
                : catchUp
                  ? catchUp.saveLabel
                  : 'Save expense'
        }
      />

      <Show when={catchUp}>
        <CatchUpActions catchUp={catchUp} />
      </Show>

      <Show when={match()} keyed>
        {(found) => (
          <catchUp.Match
            match={found}
            onSamePurchase={samePurchase}
            onAddToEntry={addToEntry}
            onSeparate={notTheSame}
            onClose={() => setMatch(null)}
          />
        )}
      </Show>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete entry'}
        </button>
      </Show>

      <Show when={duplicates()}>
        <DuplicateDialog
          matches={duplicates()}
          noun="expense"
          onConfirm={() => {
            setDupAcknowledged(true)
            handleSave()
          }}
          onClose={() => setDuplicates(null)}
        />
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDelete
          situation={props.queued ? 'unsent' : changeLater() ? 'queued' : 'in-sheet'}
          noun="expense"
          business={props.business}
          type={'expense'}
          evidenceUrl={driveLink()}
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      </Show>
    </Sheet>
  )
}
