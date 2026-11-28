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
  ASSET_CLASSES,
  STARTUP_AMORTIZE_ALL,
  STARTUP_DEDUCT_NOW,
  SPECIAL_ALLOWANCE_FULL,
  SPECIAL_ALLOWANCE_NONE,
  assetDeduction,
  classOf,
  usesMidQuarter,
} from '../lib/depreciation.js'
import { assetProblems } from '../lib/asset-records.js'
import { deleteAsset, saveAsset } from '../lib/asset-store.js'

const text = (v) => (v === '' || v === undefined || v === null ? '' : String(v))
const money = (cents) => formatMoney(cents / 100)

//
// One thing the business bought to keep, for the asset register: what it is, what
// kind, what it cost and when it went into service, and how much of it to expense
// now. What it deducts is shown as you fill it in, from the same rules the
// Summary uses (see depreciation.js), so the choices — expensing part under
// section 179, taking or declining the special allowance — show their effect.
//
// `assets` is the whole register (as fields), which decides the convention; the
// form's own asset is swapped in for the version already in it.
//
export default function AssetForm(props) {
  const isEdit = Boolean(props.record)
  const initial = props.record?.fields ?? {}
  const newId = shortId(makeId())

  const [description, setDescription] = createSignal(text(initial.description))
  const [cls, setCls] = createSignal(text(initial.class))
  const [acquired, setAcquired] = createSignal(text(initial.acquired))
  const [placed, setPlaced] = createSignal(text(initial.placed))
  const [cost, setCost] = createSignal(initial.cost ? String(initial.cost) : '')
  const [use, setUse] = createSignal(
    text(initial.businessUse === '' ? 100 : (initial.businessUse ?? 100)),
  )
  const [s179, setS179] = createSignal(text(initial.section179))
  const [special, setSpecial] = createSignal(
    text(initial.specialAllowance) || SPECIAL_ALLOWANCE_FULL,
  )
  const [election, setElection] = createSignal(text(initial.election) || STARTUP_DEDUCT_NOW)
  const [disposed, setDisposed] = createSignal(text(initial.disposed))
  const [notes, setNotes] = createSignal(text(initial.notes))
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const kind = () => classOf(cls())?.kind
  const personal = () => kind() === 'personal'
  const real = () => kind() === 'real'
  const startup = () => kind() === 'startup'
  const amortized = () => startup() || kind() === 'intangible'

  const fields = () => ({
    description: description().trim(),
    class: cls(),
    acquired: personal() ? acquired() : '',
    placed: placed(),
    cost: Number(cost()) || 0,
    businessUse: amortized() ? '' : use(),
    section179: personal() ? s179() : '',
    specialAllowance: personal() ? special() : '',
    election: startup() ? election() : '',
    disposed: amortized() ? '' : disposed(),
    notes: notes().trim(),
  })
  const problems = () => assetProblems(fields(), todayISO())
  const canSave = () => online() && state.signedIn

  // What this does in its first year, from the rules the Summary uses.
  const preview = () => {
    const f = fields()
    if (problems().length > 0 || !f.placed) return null
    const year = Number(f.placed.slice(0, 4))
    const others = props.assets.filter((a) => a !== props.record?.fields)
    const register = [...others, f]
    return {
      year,
      d: assetDeduction(f, year, register),
      midQuarter: usesMidQuarter(register, year),
    }
  }

  const dirty = () => {
    if (saving() || deleting()) return false
    return Object.entries(fields()).some(([k, v]) => text(v) !== text(initial[k] ?? ''))
  }

  async function handleSave() {
    if (saving() || problems().length > 0 || !canSave()) return
    setSaving(true)
    try {
      const saved = await saveAsset(props.business, fields(), props.record, { id: newId })
      showToast(isEdit ? 'Asset updated' : 'Asset added')
      props.onSaved(saved)
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
      setSaving(false)
    }
  }

  async function performDelete() {
    setDeleting(true)
    try {
      await deleteAsset(props.business, props.record)
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn’t delete: ${err.message}`, { cause: err })
    }
    showToast('Asset deleted')
    props.onDeleted()
  }

  return (
    <Sheet
      title={`${isEdit ? 'Edit' : 'Add'} asset · ${props.business.name}`}
      dirty={dirty()}
      onClose={props.onClose}
    >
      <p class="form-note">
        <Icon name="info" />
        <span>
          Something you bought to keep using — equipment, furniture, a building — is usually
          deducted over several years instead of all at once. Items under{' '}
          {usd(RULES.deMinimisSafeHarborCents.value)} can generally be logged as an ordinary expense
          instead.
        </span>
      </p>

      <div class="field">
        <FieldLabel for="asset-description">What is it?</FieldLabel>
        <input
          id="asset-description"
          type="text"
          placeholder="e.g. Laptop, or Espresso machine"
          value={description()}
          onInput={(e) => setDescription(e.target.value)}
        />
      </div>

      <ChipGroup
        label="What kind of property?"
        options={ASSET_CLASSES.map((c) => c.id)}
        value={cls()}
        onChange={setCls}
        hint={
          <InfoHint title="property classes" href="https://www.irs.gov/publications/p946">
            The class sets how many years it’s depreciated over. Cars and other vehicles aren’t
            here: they have their own limits, and if you use the standard mileage rate the vehicle
            isn’t depreciated at all.
          </InfoHint>
        }
      />
      <Show when={classOf(cls())}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>{classOf(cls()).hint}</span>
        </p>
      </Show>

      <Show when={cls()}>
        <NumberField
          id="asset-cost"
          label={startup() ? 'Total start-up costs' : real() ? 'Cost of the building' : 'Cost'}
          prefix="$"
          decimals={2}
          value={cost()}
          onInput={setCost}
          onCommit={setCost}
          hint={
            <InfoHint title="what it cost" href="https://www.irs.gov/publications/p946">
              {real()
                ? 'The building only — land isn’t depreciated. Include what it cost to buy and to get ready for use.'
                : startup()
                  ? `Everything spent before the business opened that you could deduct if it were already running. Up to ${usd(RULES.startupDeductionCents.value)} can be deducted at once; the rest is spread over ${RULES.amortizationMonths.value} months.`
                  : 'The price, plus sales tax, delivery and setup. That total is its basis.'}
            </InfoHint>
          }
        />

        <div class="field-row">
          <Show when={personal()}>
            <div class="field">
              <FieldLabel
                for="asset-acquired"
                hint={
                  <InfoHint title="date acquired" href="https://www.irs.gov/instructions/i4562">
                    The day you bought it. It decides which special-allowance percentage applies:
                    100% for property acquired and placed in service after 19 January 2025.
                  </InfoHint>
                }
              >
                Acquired
              </FieldLabel>
              <input
                id="asset-acquired"
                type="date"
                value={acquired()}
                onInput={(e) => setAcquired(e.target.value)}
              />
            </div>
          </Show>
          <div class="field">
            <FieldLabel
              for="asset-placed"
              hint={
                <InfoHint title="placed in service" href="https://www.irs.gov/publications/p946">
                  {startup()
                    ? 'The day the business opened for business, which is when amortization begins.'
                    : 'The day it was ready and available for use in the business, not necessarily the day you paid.'}
                </InfoHint>
              }
            >
              {startup() ? 'Business began' : 'Placed in service'}
            </FieldLabel>
            <input
              id="asset-placed"
              type="date"
              value={placed()}
              onInput={(e) => setPlaced(e.target.value)}
            />
          </div>
        </div>

        <Show when={!amortized()}>
          <NumberField
            id="asset-use"
            label="Business use"
            suffix="%"
            decimals={0}
            value={use()}
            onInput={setUse}
            onCommit={setUse}
            hint={
              <InfoHint title="business use" href="https://www.irs.gov/publications/p946">
                Only the part used for the business is depreciated. For equipment used for both,
                enter the business share.
              </InfoHint>
            }
          />
        </Show>

        <Show when={personal()}>
          <NumberField
            id="asset-179"
            label="Expense now under section 179 (optional)"
            prefix="$"
            decimals={2}
            value={s179()}
            onInput={setS179}
            onCommit={setS179}
            hint={
              <InfoHint title="section 179" href="https://www.irs.gov/instructions/i4562">
                Section 179 lets you deduct part or all of the cost in the first year. For 2026 the
                most is {usd(RULES.section179Limit2026Cents.value)}, and it can’t be more than the
                business’s income for the year. Bizlog flags it if you pass the limit; the income
                limit is for you and your preparer.
              </InfoHint>
            }
          />
          <ChipGroup
            label="Special depreciation allowance"
            options={[
              { id: SPECIAL_ALLOWANCE_FULL, label: 'Take it' },
              { id: SPECIAL_ALLOWANCE_NONE, label: 'Elect out' },
            ]}
            value={special()}
            onChange={setSpecial}
            hint={
              <InfoHint title="the special allowance" href="https://www.irs.gov/instructions/i4562">
                Bonus depreciation: for qualified property acquired and placed in service after 19
                January 2025 it’s 100% of what’s left after section 179; for property acquired
                earlier and placed in service in 2025, 40%. You can elect out for a whole class of
                property in a year, which spreads the deduction over the recovery period instead.
              </InfoHint>
            }
          />
        </Show>

        <Show when={startup()}>
          <ChipGroup
            label="How to deduct it"
            options={[
              { id: STARTUP_DEDUCT_NOW, label: 'Deduct up to $5,000 now' },
              { id: STARTUP_AMORTIZE_ALL, label: 'Amortize it all' },
            ]}
            value={election()}
            onChange={setElection}
          />
        </Show>

        <Show when={!amortized()}>
          <div class="field">
            <FieldLabel for="asset-disposed">Sold or disposed of (optional)</FieldLabel>
            <input
              id="asset-disposed"
              type="date"
              value={disposed()}
              onInput={(e) => setDisposed(e.target.value)}
            />
          </div>
        </Show>

        <Show when={preview()}>
          <p class="computed-amount">
            {preview().year}: <strong>{money(preview().d.totalCents)}</strong>
            <Show when={personal() && preview().d.totalCents > 0}>
              {' '}
              ({money(preview().d.section179Cents)} section 179 · {money(preview().d.specialCents)}{' '}
              special allowance · {money(preview().d.macrsCents)} MACRS)
            </Show>
          </p>
          <Show when={preview().midQuarter && personal()}>
            <p class="form-note" role="note">
              <Icon name="info" />
              <span>
                More than {RULES.midQuarterThresholdPercent.value}% of {preview().year}’s purchases
                went into service in the last three months, so the mid-quarter convention applies to
                them all.
              </span>
            </p>
          </Show>
          <For each={preview().d.notes}>
            {(note) => (
              <p class="form-note" role="note">
                <Icon name="alert" />
                <span>{note}</span>
              </p>
            )}
          </For>
        </Show>
      </Show>

      <div class="field">
        <FieldLabel for="asset-notes">Notes (optional)</FieldLabel>
        <input
          id="asset-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={problems().length > 0 && (cost() !== '' || isEdit)}>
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
        {saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Add asset'}
      </button>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting() || !canSave()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete this asset'}
        </button>
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDialog
          title="Delete this asset?"
          tone="danger"
          confirmLabel="Delete asset"
          busyLabel="Deleting…"
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        >
          <p>
            This removes the row from the Assets tab of your Sheet, and the depreciation it produces
            in every year. If you sold it or stopped using it, enter the date instead, so earlier
            years stay as they were claimed. Google Sheets’ version history can bring the row back,
            and records a tax return relies on are generally kept for at least three years after
            it’s filed.
          </p>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
