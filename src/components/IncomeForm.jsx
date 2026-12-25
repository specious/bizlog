import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import ChipGroup from './ChipGroup.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import DuplicateDialog from './DuplicateDialog.jsx'
import DraftNotice from './DraftNotice.jsx'
import LateNote from './LateNote.jsx'
import CatchUpBanner from './CatchUpBanner.jsx'
import CatchUpActions from './CatchUpActions.jsx'
import Icon from './Icon.jsx'
import SaveBar from './SaveBar.jsx'
import { figureText, formatMoney, todayISO } from '../lib/format.js'
import { anythingEntered, listInWords, missingBasics } from '../lib/completeness.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { online, showToast, state } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { createDraftSaver } from '../lib/drafts.js'
import { checkForDuplicates } from '../lib/known-entries.js'
import { queueDelete, queueUpdate } from '../lib/pending-edits.js'
import {
  DEFAULT_INCOME_KIND,
  FORMS_EXPECTED,
  INCOME_KINDS,
  RECEIVED_VIA,
  formsHint,
  kindOf,
} from '../lib/income.js'
import { similarity } from '../lib/duplicates.js'
import { historyLookup, historyNote, knownNames } from '../lib/vendor-history.js'

const LAST_VIA_KEY = 'bizlog.lastReceivedVia'

// Remembering how the last payment arrived is a nicety (see ExpenseForm's
// payment method): storage that refuses is ignored.
const lastReceivedVia = () => {
  try {
    return localStorage.getItem(LAST_VIA_KEY)
  } catch {
    return null
  }
}
const rememberReceivedVia = (via) => {
  try {
    localStorage.setItem(LAST_VIA_KEY, via)
  } catch {
    // Not remembered; the next one starts on the default.
  }
}

//
// What a business was paid. Doubles as the quick-capture form (no `entry` — goes
// through the local outbox, so it works with no signal: a cash tip logged on the
// spot) and the Ledger's edit form (`entry`, or `queued` for one not yet sent),
// the same way ExpenseForm does. Income takes no files, so there's no tray.
//
// The teaching is in the fields: what the IRS counts as income and where each
// kind lands on Schedule C (see income.js), why the amount is before the
// platform's fees, and what to expect from the payer's 1099.
//
export default function IncomeForm(props) {
  const isEdit = Boolean(props.entry || props.queued)
  const initial = (props.entry ?? props.queued)?.fields
  // A card from Catch up (see ExpenseForm, and CatchUp.jsx): `prefill` is what it
  // starts with and `catchUp` its context. It has no draft of its own (what's
  // typed is kept on the card), and leaving it keeps that on the list.
  const catchUp = props.catchUp

  const [draft, setDraft] = createSignal(isEdit || props.prefill ? null : (props.draft ?? null))
  const d = (props.prefill ?? draft())?.data
  const saver = isEdit ? null : (catchUp?.saver ?? createDraftSaver(props.business.id, 'income'))

  const [amount, setAmount] = createSignal(initial ? figureText(initial.amount) : (d?.amount ?? ''))
  const [payer, setPayer] = createSignal(initial?.payer || d?.payer || '')
  const [kind, setKind] = createSignal(initial?.kind || d?.kind || DEFAULT_INCOME_KIND)
  const blankVia = lastReceivedVia() || ''
  const [via, setVia] = createSignal(initial?.receivedVia || d?.receivedVia || blankVia)
  const [form, setForm] = createSignal(initial?.form || d?.form || '')
  // A date nobody picked is "today" (see ExpenseForm).
  const [dateTouched, setDateTouched] = createSignal(Boolean(d?.dateTouched))
  const [date, setDate] = createSignal(initial?.date || (d?.dateTouched ? d.date : todayISO()))
  const [description, setDescription] = createSignal(initial?.description || d?.description || '')
  const [notes, setNotes] = createSignal(initial?.notes || d?.notes || '')
  // Whether anything said the kind and how it was received, as against their
  // being what a new entry starts on; and what history filled in (see payerTyped).
  const [kindChosen, setKindChosen] = createSignal(Boolean(d?.kind))
  const [viaChosen, setViaChosen] = createSignal(Boolean(d?.receivedVia))
  const chooseKind = (id) => {
    setKindChosen(true)
    setKind(id)
  }
  const chooseVia = (id) => {
    setViaChosen(true)
    setVia(id)
  }
  const [fromHistory, setFromHistory] = createSignal(catchUp?.filled ?? null)
  // A card suggests the payers logged before and fills in from them.
  const lookUp = catchUp && historyLookup('income', catchUp.known)
  const payerNames = catchUp ? knownNames('income', catchUp.known) : []
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)
  const [duplicates, setDuplicates] = createSignal(null)
  const [dupAcknowledged, setDupAcknowledged] = createSignal(false)

  const changeLater = () => Boolean(props.entry?.offline) || !(online() && state.signedIn)
  const ownId = () => props.entry?.id ?? (props.queued ? shortId(props.queued.id) : undefined)

  // Anything typed or chosen (see ExpenseForm).
  const started = () =>
    anythingEntered([
      amount(),
      payer(),
      description(),
      notes(),
      form(),
      kind() !== DEFAULT_INCOME_KIND,
      via() !== blankVia,
      dateTouched(),
    ])

  // Why this can't be saved as it stands, or null.
  const blocker = () => {
    if (!isEdit && !started()) {
      return 'Enter anything (an amount, who paid) and you can save it. The rest can wait.'
    }
    return date() === '' ? 'Enter the date to save this.' : null
  }
  const valid = () => blocker() === null

  // What could still be filled in, said beside a button that can be pressed.
  const later = () => {
    const missing = missingBasics({
      type: 'income',
      fields: { amount: amount(), payer: payer(), date: date() },
    })
    return missing.length > 0 && !isEdit
      ? `You can save now and add the ${listInWords(missing)} later.`
      : null
  }

  const dirty = () => {
    if (saving() || deleting() || catchUp) return false
    if (!isEdit) return started()
    return (
      amount() !== figureText(initial.amount) ||
      payer() !== (initial.payer || '') ||
      description() !== (initial.description || '') ||
      notes() !== (initial.notes || '') ||
      kind() !== (initial.kind || DEFAULT_INCOME_KIND) ||
      via() !== (initial.receivedVia || '') ||
      form() !== (initial.form || '') ||
      date() !== initial.date
    )
  }

  // What's typed so far, in the shape a draft (or a Catch up card) keeps.
  const typedData = () => ({
    amount: amount(),
    payer: payer(),
    // On a card, only what something said, so history can still fill them.
    kind: catchUp && !kindChosen() ? '' : kind(),
    receivedVia: catchUp && !viaChosen() ? '' : via(),
    form: form(),
    date: date(),
    dateTouched: dateTouched(),
    description: description(),
    notes: notes(),
  })

  if (saver) {
    createEffect(() => {
      const next = { data: typedData(), files: [], empty: !started() }
      if (!saving()) saver.save(next)
    })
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

  async function startOver() {
    await saver.clear()
    saver.resume()
    setDraft(null)
    setAmount('')
    setPayer('')
    setKind(DEFAULT_INCOME_KIND)
    setKindChosen(false)
    setViaChosen(false)
    setVia(lastReceivedVia() || '')
    setForm('')
    setDateTouched(false)
    setDate(todayISO())
    setDescription('')
    setNotes('')
  }

  function keepCard() {
    saver.save({ data: typedData(), files: [] })
    return saver.flush()
  }

  function close() {
    if (!catchUp) saver?.clear()
    else if (!saving()) catchUp.onKeep(keepCard())
    props.onClose()
  }

  const notNow = () => {
    if (!saving()) catchUp.onNotNow(keepCard())
  }

  // A payer logged before brings the kind and how it arrived (see ExpenseForm's
  // vendorTyped).
  function payerTyped(value) {
    setPayer(value)
    if (!lookUp) return
    const found = lookUp(value)
    const before = fromHistory()
    if (before && !found && similarity(value, before.name) >= 0.85) return
    if (before?.values.kind === kind()) {
      setKind(DEFAULT_INCOME_KIND)
      setKindChosen(false)
    }
    if (before?.values.receivedVia === via()) {
      setVia(blankVia)
      setViaChosen(false)
    }
    const used = {}
    if (found?.values.kind && !kindChosen()) chooseKind((used.kind = found.values.kind))
    if (found?.values.receivedVia && !viaChosen()) {
      chooseVia((used.receivedVia = found.values.receivedVia))
    }
    setFromHistory(Object.keys(used).length > 0 ? { name: found.name, values: used } : null)
  }

  // Date, payer or amount changed from how the entry was opened.
  const keyFieldsChanged = (fields) =>
    !initial ||
    fields.payer !== (initial.payer || '') ||
    fields.date !== initial.date ||
    Number(fields.amount) !== Number(initial.amount)

  async function askAboutDuplicates(fields) {
    if (dupAcknowledged() || !keyFieldsChanged(fields)) return false
    const found = await checkForDuplicates(
      props.business,
      { type: 'income', fields },
      { files: [], excludeId: ownId() },
    )
    if (found.length === 0) return false
    setDuplicates(found)
    return true
  }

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
    const fields = {
      date: date(),
      payer: payer().trim(),
      amount: amount(),
      kind: kind(),
      receivedVia: via(),
      form: form(),
      description: description().trim(),
      notes: notes().trim(),
    }

    if (await askAboutDuplicates(fields)) {
      setSaving(false)
      return
    }

    if (isEdit) {
      try {
        if (props.queued) {
          await updateQueuedEntry(props.queued.id, { fields })
          showToast('Income updated')
          props.onSaved()
        } else if (changeLater()) {
          const queued = await queueUpdate({
            businessId: props.business.id,
            entry: props.entry,
            fields,
            files: [],
          })
          showToast(
            queued
              ? 'Saved on this device — your Sheet is updated when you’re back online'
              : 'Back as it was — nothing to send',
          )
          props.onSaved({ fields, queued: true, filesAdded: false, files: [] })
        } else {
          const saved = await updateLedgerEntry(props.business, props.entry, fields, [])
          showToast('Income updated')
          props.onSaved({ fields, evidenceUrl: saved.evidenceUrl, filesAdded: false, files: [] })
        }
      } catch (err) {
        showToast(`Couldn't save changes: ${err.message}`, 'error')
      }
      setSaving(false)
      return
    }

    try {
      await enqueueEntry({ businessId: props.business.id, type: 'income', fields, files: [] })
    } catch (err) {
      saveFailed(err)
      return
    }
    await saver?.clear()
    if (via()) rememberReceivedVia(via())
    const missing = missingBasics({ type: 'income', fields })
    showToast(
      missing.length > 0
        ? `Saved — add the ${listInWords(missing)} whenever you like`
        : `Logged ${formatMoney(amount())} · ${payer()}`,
    )
    if (!catchUp) setSaving(false)
    props.onLogged()
  }

  // Runs inside the confirmation, which shows whatever it throws.
  async function performDelete() {
    setDeleting(true)
    let queued = false
    try {
      if (props.queued) {
        await deleteQueuedEntry(props.queued.id)
      } else if (changeLater()) {
        await queueDelete({ businessId: props.business.id, entry: props.entry, trashFiles: false })
        queued = true
      } else {
        await deleteLedgerEntry(props.business, props.entry, { trashFiles: false })
      }
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
    showToast(
      queued
        ? 'Marked for deletion — it’s removed from your Sheet when you’re back online'
        : 'Income deleted',
    )
    props.onDeleted({ queued })
  }

  return (
    <Sheet
      title={
        catchUp
          ? catchUp.title
          : isEdit
            ? `Edit income · ${props.business.name}`
            : `Log income · ${props.business.name}`
      }
      dirty={dirty()}
      onClose={close}
    >
      <Show when={draft()}>
        <DraftNotice updatedAt={draft().updatedAt} filesDropped={false} onStartOver={startOver} />
      </Show>
      <Show when={catchUp}>
        <CatchUpBanner catchUp={catchUp} />
      </Show>
      <NumberField
        id="income-amount"
        label="Amount"
        prefix="$"
        decimals={2}
        large
        placeholder="0.00"
        value={amount()}
        onInput={setAmount}
        autofocus={!isEdit && !d?.amount}
        hint={
          <InfoHint
            title="what to enter as the amount"
            href="https://www.irs.gov/businesses/what-to-do-with-form-1099-k"
          >
            Enter what you earned before anything the payer or a platform took out — its fees, say.
            A Form 1099-K shows payments before fees, credits and refunds, so records that start
            from the same figure are easy to match to it; the fees go in as an expense.
          </InfoHint>
        }
      />

      <div class="field">
        <FieldLabel
          for="income-payer"
          hint={
            <InfoHint title="who paid you" href="https://www.irs.gov/instructions/i1040sc">
              The business, person or platform that paid you. Having the name makes it easy to match
              what you logged to the Forms 1099 you receive in January.
            </InfoHint>
          }
        >
          Paid by
        </FieldLabel>
        <input
          id="income-payer"
          type="text"
          placeholder="e.g. Acme Corp, or DoorDash"
          list={payerNames.length > 0 ? 'income-payers' : undefined}
          value={payer()}
          onInput={(e) => payerTyped(e.target.value)}
        />
        <Show when={payerNames.length > 0}>
          <datalist id="income-payers">
            <For each={payerNames}>{(name) => <option value={name} />}</For>
          </datalist>
        </Show>
      </div>
      <Show when={fromHistory()}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>{historyNote(fromHistory())}</span>
        </p>
      </Show>

      <ChipGroup
        label="What kind of income?"
        options={INCOME_KINDS.map((k) => k.id)}
        value={kind()}
        onChange={chooseKind}
        hint={
          <InfoHint title="income on Schedule C" href="https://www.irs.gov/instructions/i1040sc">
            All income from your business counts, from every source: cash and tips as well as checks
            and payments through apps, whether or not you get a Form 1099. Most of it is gross
            receipts (line 1); a refund you gave a customer is subtracted on line 2; other business
            income goes on line 6.
          </InfoHint>
        }
      />
      <Show when={kindOf(kind())}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            {kindOf(kind()).hint} <strong>Schedule C line {kindOf(kind()).line}.</strong>
          </span>
        </p>
      </Show>

      <ChipGroup
        label="Received by"
        options={RECEIVED_VIA}
        value={via()}
        onChange={chooseVia}
        hint={
          <InfoHint
            title="how it reached you"
            href="https://www.irs.gov/businesses/what-to-do-with-form-1099-k"
          >
            Payments by card or through a payment app are what a processor reports on a Form 1099-K.
            Cash isn’t reported by anyone, but it’s income all the same, so the log is the only
            record of it.
          </InfoHint>
        }
      />

      <ChipGroup
        label="Form to expect from the payer"
        options={FORMS_EXPECTED}
        value={form()}
        onChange={setForm}
        hint={
          <InfoHint
            title="Forms 1099"
            href="https://www.irs.gov/businesses/small-businesses-self-employed/am-i-required-to-file-a-form-1099-or-other-information-return"
          >
            {formsHint()}
          </InfoHint>
        }
      />

      <div class="field">
        <FieldLabel
          for="income-date"
          hint={
            <InfoHint title="the date" href="https://www.irs.gov/instructions/i1040sc">
              The day the money reached you. When you logged it is stamped separately, because the
              IRS wants records made at or near the time.
            </InfoHint>
          }
        >
          Date
        </FieldLabel>
        <input
          id="income-date"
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
      <Show when={!initial && !catchUp}>
        <LateNote date={date()} evidence="an invoice, a bank deposit or a payment-app record" />
      </Show>

      <div class="field">
        <FieldLabel for="income-description">What it was for (optional)</FieldLabel>
        <input
          id="income-description"
          type="text"
          placeholder="e.g. invoice 1042, or a week of deliveries"
          value={description()}
          onInput={(e) => setDescription(e.target.value)}
        />
      </div>

      <div class="field">
        <FieldLabel for="income-notes">Notes (optional)</FieldLabel>
        <input
          id="income-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <SaveBar
        secondary={catchUp && { label: 'Not now', onClick: notNow }}
        blocker={blocker()}
        later={later()}
        busy={saving()}
        onSave={handleSave}
        label={
          saving()
            ? 'Saving…'
            : isEdit
              ? 'Save changes'
              : catchUp
                ? catchUp.saveLabel
                : 'Save income'
        }
      />

      <Show when={catchUp}>
        <CatchUpActions catchUp={catchUp} />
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
          noun="income entry"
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
          noun="income entry"
          business={props.business}
          type="income"
          evidenceUrl={null}
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      </Show>
    </Sheet>
  )
}
