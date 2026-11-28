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
import { RULES, usd } from '../lib/rules.js'
import {
  EXPENSE_KEYS,
  REGULAR,
  SIMPLIFIED,
  homeOfficeDeduction,
  homeOfficeProblems,
} from '../lib/home-office.js'
import { deleteHomeOffice, saveHomeOffice } from '../lib/home-office-store.js'

const text = (v) => (v === '' || v === undefined || v === null ? '' : String(v))
const money = (cents) => formatMoney(cents / 100)
const LABELS = {
  mortgageInterest: 'Mortgage interest',
  realEstateTaxes: 'Real estate taxes',
  insurance: 'Homeowners or renters insurance',
  rent: 'Rent',
  repairs: 'Repairs and maintenance',
  utilities: 'Utilities',
  otherExpenses: 'Other home expenses',
}

//
// The home office for one year: which method, the size of the space, and — for the
// regular method — the home's size and what it cost to keep. The deduction is
// shown as it's filled in (see home-office.js), against the business's profit, which
// limits it. Saved straight to the Sheet, so it needs a connection and a sign-in,
// and says so.
//
export default function HomeOfficeForm(props) {
  const isEdit = Boolean(props.record)
  const initial = props.record?.fields ?? {}
  const newId = shortId(makeId())

  const [method, setMethod] = createSignal(text(initial.method) || SIMPLIFIED)
  const [office, setOffice] = createSignal(text(initial.officeSqFt))
  const [home, setHome] = createSignal(text(initial.homeSqFt))
  const [months, setMonths] = createSignal(text(initial.months))
  const [values, setValues] = createSignal(
    Object.fromEntries(EXPENSE_KEYS.map(([k]) => [k, text(initial[k])])),
  )
  const [basis, setBasis] = createSignal(text(initial.homeBasis))
  const [firstUsed, setFirstUsed] = createSignal(text(initial.firstUsed))
  const [carryover, setCarryover] = createSignal(text(initial.carryover))
  const [notes, setNotes] = createSignal(text(initial.notes))
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const regular = () => method() === REGULAR
  const fields = () => ({
    year: props.year,
    method: method(),
    officeSqFt: office(),
    homeSqFt: regular() ? home() : '',
    months: regular() ? months() : '',
    ...Object.fromEntries(EXPENSE_KEYS.map(([k]) => [k, regular() ? values()[k] : ''])),
    homeBasis: regular() ? basis() : '',
    firstUsed: regular() ? firstUsed() : '',
    carryover: regular() ? carryover() : '',
    notes: notes().trim(),
  })
  const problems = () => homeOfficeProblems(fields(), todayISO())
  const canSave = () => online() && state.signedIn
  const result = () =>
    problems().length === 0 ? homeOfficeDeduction(fields(), props.year, props.profitCents) : null
  const dirty = () =>
    !saving() &&
    !deleting() &&
    Object.entries(fields()).some(([k, v]) => k !== 'year' && text(v) !== text(initial[k] ?? ''))

  async function handleSave() {
    if (saving() || problems().length > 0 || !canSave()) return
    setSaving(true)
    try {
      const saved = await saveHomeOffice(props.business, fields(), props.record, { id: newId })
      showToast('Home office saved')
      props.onSaved(saved)
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
      setSaving(false)
    }
  }

  async function performDelete() {
    setDeleting(true)
    try {
      await deleteHomeOffice(props.business, props.record)
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn’t delete: ${err.message}`, { cause: err })
    }
    showToast('Home office details deleted')
    props.onDeleted()
  }

  return (
    <Sheet
      title={`${props.year} home office · ${props.business.name}`}
      dirty={dirty()}
      onClose={props.onClose}
    >
      <p class="form-note">
        <Icon name="info" />
        <span>
          The space has to be used regularly and exclusively for the business, and be your principal
          place of business, a place you meet clients, or a separate structure. If part of it is
          also the family’s, it doesn’t qualify.
        </span>
      </p>

      <ChipGroup
        label="Method"
        options={[
          { id: SIMPLIFIED, label: 'Simplified' },
          { id: REGULAR, label: 'Actual expenses' },
        ]}
        value={method()}
        onChange={setMethod}
        hint={
          <InfoHint
            title="the two methods"
            href="https://www.irs.gov/businesses/small-businesses-self-employed/simplified-option-for-home-office-deduction"
          >
            Simplified is {usd(RULES.homeOfficeSimplifiedRateCents.value)} for each square foot of
            the space, up to {RULES.homeOfficeSimplifiedMaxSquareFeet.value} square feet, with no
            expenses to track and no depreciation. Actual expenses (Form 8829) is the space’s share
            of what the home costs to run, plus depreciation of the building. You choose a method
            each year, on your return.
          </InfoHint>
        }
      />

      <NumberField
        id="ho-office"
        label="Size of the space"
        suffix="sq ft"
        decimals={0}
        value={office()}
        onInput={setOffice}
        onCommit={setOffice}
      />

      <Show when={regular()}>
        <NumberField
          id="ho-home"
          label="Size of the whole home"
          suffix="sq ft"
          decimals={0}
          value={home()}
          onInput={setHome}
          onCommit={setHome}
          hint={
            <InfoHint title="the business percentage" href="https://www.irs.gov/publications/p587">
              The space’s share of the home’s area is the share of each expense you can deduct.
            </InfoHint>
          }
        />
        <NumberField
          id="ho-months"
          label="Months used for business this year"
          decimals={0}
          placeholder="12"
          value={months()}
          onInput={setMonths}
          onCommit={setMonths}
        />
        <p class="hint">What the whole home cost for the year, before taking the space’s share:</p>
        <For each={EXPENSE_KEYS}>
          {([key]) => (
            <NumberField
              id={`ho-${key}`}
              label={LABELS[key]}
              prefix="$"
              decimals={2}
              value={values()[key]}
              onInput={(v) => setValues({ ...values(), [key]: v })}
              onCommit={(v) => setValues({ ...values(), [key]: v })}
            />
          )}
        </For>
        <NumberField
          id="ho-basis"
          label="What the building cost (without the land)"
          prefix="$"
          decimals={2}
          value={basis()}
          onInput={setBasis}
          onCommit={setBasis}
          hint={
            <InfoHint title="depreciating the home" href="https://www.irs.gov/publications/p587">
              The cost of the building, not the land — or its value when you began using the space
              for business, if that’s less. The business share is depreciated over 39 years. Leave
              it empty to take no depreciation.
            </InfoHint>
          }
        />
        <div class="field">
          <FieldLabel for="ho-first">First used for business</FieldLabel>
          <input
            id="ho-first"
            type="date"
            value={firstUsed()}
            onInput={(e) => setFirstUsed(e.target.value)}
          />
        </div>
        <NumberField
          id="ho-carry"
          label="Carried over from last year (optional)"
          prefix="$"
          decimals={2}
          value={carryover()}
          onInput={setCarryover}
          onCommit={setCarryover}
          hint={
            <InfoHint title="the carryover" href="https://www.irs.gov/publications/p587">
              The deduction can’t be more than the business’s income for the year. What it couldn’t
              use carries to the next year; enter last year’s excess here. Bizlog shows the excess
              but doesn’t track it from year to year.
            </InfoHint>
          }
        />
      </Show>

      <Show when={result()}>
        <p class="computed-amount">
          {props.year}: <strong>{money(result().allowedCents)}</strong>
          <Show when={result().businessPercent !== null}>
            {' '}
            ({result().businessPercent.toFixed(1)}% of the home)
          </Show>
        </p>
        <For each={result().notes}>
          {(note) => (
            <p class="form-note" role="note">
              <Icon name="alert" />
              <span>{note}</span>
            </p>
          )}
        </For>
      </Show>

      <div class="field">
        <FieldLabel for="ho-notes">Notes (optional)</FieldLabel>
        <input
          id="ho-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={problems().length > 0 && (office() !== '' || isEdit)}>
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
        {saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Save'}
      </button>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting() || !canSave()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete these details'}
        </button>
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDialog
          title={`Delete the ${props.year} home office details?`}
          tone="danger"
          confirmLabel="Delete details"
          busyLabel="Deleting…"
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        >
          <p>
            This removes the row from the Home Office tab of your Sheet and the deduction it
            produces for {props.year}. Google Sheets’ version history can bring it back, and records
            a tax return relies on are generally kept for at least three years after it’s filed.
          </p>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
