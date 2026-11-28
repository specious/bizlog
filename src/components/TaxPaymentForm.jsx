import { createSignal, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import NumberField from './NumberField.jsx'
import Icon from './Icon.jsx'
import { formatMoney, todayISO } from '../lib/format.js'
import { makeId, shortId } from '../lib/id.js'
import { online, showToast, state } from '../lib/store.js'
import {
  OVERPAYMENT_METHOD,
  PAYMENT_METHODS,
  installmentDates,
  taxPaymentProblems,
} from '../lib/estimated-tax.js'
import { deleteTaxPayment, saveTaxPayment } from '../lib/tax-payment-store.js'

const text = (v) => (v === '' || v === undefined || v === null ? '' : String(v))

//
// An estimated tax payment made to the IRS: when, how much, for which year, how.
// It's a record of something done online or by post — not logged in a car park —
// so, like the vehicle details, saving needs a connection and a Google sign-in
// (and says so), and what's typed stays if a save fails.
//
// `year` is the tax year the Summary is showing, which a new payment starts on;
// `record` is a saved payment being changed, or null.
//
export default function TaxPaymentForm(props) {
  const isEdit = Boolean(props.record)
  const initial = props.record?.fields
  // Chosen once, so a save tried again after a lost answer is the same payment.
  const newId = shortId(makeId())

  const [amount, setAmount] = createSignal(initial ? String(initial.amount) : '')
  const [date, setDate] = createSignal(initial?.date || todayISO())
  const [dateTouched, setDateTouched] = createSignal(isEdit)
  const [year, setYear] = createSignal(String(initial?.year || props.year))
  const [method, setMethod] = createSignal(initial?.method || '')
  const [confirmation, setConfirmation] = createSignal(text(initial?.confirmation))
  const [notes, setNotes] = createSignal(text(initial?.notes))
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const fields = () => ({
    date: date(),
    amount: amount(),
    year: Number(year()),
    method: method(),
    confirmation: confirmation().trim(),
    notes: notes().trim(),
  })
  const problems = () => taxPaymentProblems(fields(), todayISO())
  const canSave = () => online() && state.signedIn
  const years = () => [props.year - 1, props.year, props.year + 1]

  const dirty = () => {
    if (saving() || deleting()) return false
    const f = fields()
    return (
      amount() !== (initial ? String(initial.amount) : '') ||
      date() !== (initial?.date || todayISO()) ||
      f.year !== Number(initial?.year || props.year) ||
      f.method !== (initial?.method || '') ||
      f.confirmation !== text(initial?.confirmation) ||
      f.notes !== text(initial?.notes)
    )
  }

  // An overpayment from last year counts as paid on April 15, so a new one starts there.
  function chooseMethod(next) {
    setMethod(next)
    if (next === OVERPAYMENT_METHOD && !dateTouched()) {
      setDate(installmentDates(Number(year()))[0].calendar)
    }
  }

  async function handleSave() {
    if (saving() || problems().length > 0 || !canSave()) return
    setSaving(true)
    try {
      const saved = await saveTaxPayment(props.business, fields(), props.record, { id: newId })
      showToast(isEdit ? 'Payment updated' : `Logged ${formatMoney(fields().amount)} paid`)
      props.onSaved(saved)
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
      setSaving(false)
    }
  }

  async function performDelete() {
    setDeleting(true)
    try {
      await deleteTaxPayment(props.business, props.record)
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn’t delete: ${err.message}`, { cause: err })
    }
    showToast('Payment deleted')
    props.onDeleted()
  }

  return (
    <Sheet
      title={`${isEdit ? 'Edit' : 'Log'} tax payment · ${props.business.name}`}
      dirty={dirty()}
      onClose={props.onClose}
    >
      <NumberField
        id="payment-amount"
        label="Amount paid"
        prefix="$"
        decimals={2}
        large
        placeholder="0.00"
        value={amount()}
        onInput={setAmount}
        autofocus={!isEdit}
        hint={
          <InfoHint title="what you paid" href="https://www.irs.gov/faqs/estimated-tax">
            What you actually paid the IRS toward this year’s tax. Nothing is withheld from
            self-employment income, so these payments, made four times a year, are how it’s paid as
            you go.
          </InfoHint>
        }
      />

      <div class="field-row">
        <div class="field">
          <FieldLabel
            for="payment-date"
            hint={
              <InfoHint title="the date" href="https://www.irs.gov/instructions/i2210">
                The day you paid, not the due date. What counts at each due date is what you’d paid
                by then; a payment made after a due date goes toward the earliest installment still
                short.
              </InfoHint>
            }
          >
            Date paid
          </FieldLabel>
          <input
            id="payment-date"
            type="date"
            value={date()}
            onInput={(e) => {
              setDateTouched(true)
              setDate(e.target.value)
            }}
          />
        </div>
        <div class="field">
          <FieldLabel
            for="payment-year"
            hint={
              <InfoHint title="the tax year" href="https://www.irs.gov/faqs/estimated-tax">
                The year the tax is for. The last installment is due in January of the year after,
                so a January payment is usually for the year before.
              </InfoHint>
            }
          >
            For tax year
          </FieldLabel>
          <select id="payment-year" value={year()} onChange={(e) => setYear(e.currentTarget.value)}>
            <For each={years()}>{(y) => <option value={String(y)}>{y}</option>}</For>
          </select>
        </div>
      </div>

      <ChipGroup
        label="How you paid"
        options={PAYMENT_METHODS}
        value={method()}
        onChange={chooseMethod}
        hint={
          <InfoHint title="how you paid" href="https://www.irs.gov/instructions/i2210">
            A refund you chose to apply to this year’s tax counts as paid on April 15, the first
            installment’s date (or the day you paid it, if that was later).
          </InfoHint>
        }
      />

      <div class="field">
        <FieldLabel
          for="payment-confirmation"
          hint={
            <InfoHint title="keeping proof" href="https://www.irs.gov/faqs/estimated-tax">
              Keep the confirmation number, or the cancelled check or card statement: it’s how you
              show a payment was made, and when.
            </InfoHint>
          }
        >
          Confirmation (optional)
        </FieldLabel>
        <input
          id="payment-confirmation"
          type="text"
          placeholder="e.g. the Direct Pay confirmation number"
          value={confirmation()}
          onInput={(e) => setConfirmation(e.target.value)}
        />
      </div>

      <div class="field">
        <FieldLabel for="payment-notes">Notes (optional)</FieldLabel>
        <input
          id="payment-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={problems().length > 0 && (amount() !== '' || isEdit)}>
        <p class="field-error" role="alert">
          {problems()[0]}
        </p>
      </Show>
      <Show when={!canSave()}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>Saving needs a connection and a Google sign-in. What you’ve typed stays here.</span>
        </p>
      </Show>

      <button
        class="btn btn-primary btn-block"
        type="button"
        disabled={saving() || problems().length > 0 || !canSave()}
        onClick={handleSave}
      >
        {saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Save payment'}
      </button>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting() || !canSave()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete this payment'}
        </button>
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDialog
          title="Delete this payment?"
          tone="danger"
          confirmLabel="Delete payment"
          busyLabel="Deleting…"
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        >
          <p>
            This removes the row from the Tax Payments tab of your Sheet. It doesn’t change what you
            paid the IRS — only the record of it — and Google Sheets’ version history can bring the
            row back. Keep your payment confirmations: records a tax return relies on are generally
            kept for at least three years after it’s filed.
          </p>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
