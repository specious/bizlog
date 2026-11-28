import { createSignal, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import NumberField from './NumberField.jsx'
import Icon from './Icon.jsx'
import { makeId, shortId } from '../lib/id.js'
import { online, showToast, state } from '../lib/store.js'
import { taxYearProblems } from '../lib/estimated-tax.js'
import { RULES, usd } from '../lib/rules.js'
import { saveTaxYear } from '../lib/tax-payment-store.js'

const YES_NO = ['Yes', 'No']
const text = (v) => (v === '' || v === undefined || v === null ? '' : String(v))

//
// What Bizlog needs to say what avoids an underpayment penalty (see
// estimated-tax.js): last year's tax, which side of the income limit last year's
// income was on, and — if known — what's expected this year and what's withheld
// from other income. Everything but the year is optional: the Summary works from
// whatever is here.
//
export default function TaxYearForm(props) {
  const isEdit = Boolean(props.record)
  const initial = props.record?.fields ?? {}
  const newId = shortId(makeId())

  const [priorTax, setPriorTax] = createSignal(text(initial.priorTax))
  const [agiOver, setAgiOver] = createSignal(text(initial.priorAgiOver))
  const [noTax, setNoTax] = createSignal(text(initial.priorNoTax))
  const [expected, setExpected] = createSignal(text(initial.expectedTax))
  const [withholding, setWithholding] = createSignal(text(initial.withholding))
  const [notes, setNotes] = createSignal(text(initial.notes))
  const [saving, setSaving] = createSignal(false)

  const fields = () => ({
    year: props.year,
    priorTax: priorTax(),
    priorAgiOver: agiOver(),
    priorNoTax: noTax(),
    expectedTax: expected(),
    withholding: withholding(),
    notes: notes().trim(),
  })
  const problems = () => taxYearProblems(fields())
  const canSave = () => online() && state.signedIn
  const dirty = () =>
    !saving() &&
    Object.entries(fields()).some(([k, v]) => k !== 'year' && text(v) !== text(initial[k]))

  async function handleSave() {
    if (saving() || problems().length > 0 || !canSave()) return
    setSaving(true)
    try {
      const saved = await saveTaxYear(props.business, fields(), props.record, { id: newId })
      showToast('Saved')
      props.onSaved(saved)
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={`${props.year} estimated tax · ${props.business.name}`}
      dirty={dirty()}
      onClose={props.onClose}
    >
      <p class="form-note">
        <Icon name="info" />
        <span>
          Bizlog can’t know your tax for the year, so it works from what you tell it. Last year’s
          tax is enough to show what pays enough in, and everything here is optional.
        </span>
      </p>

      <NumberField
        id="taxyear-prior"
        label="Last year’s total tax"
        prefix="$"
        decimals={2}
        value={priorTax()}
        onInput={setPriorTax}
        onCommit={setPriorTax}
        hint={
          <InfoHint title="last year’s tax" href="https://www.irs.gov/instructions/i2210">
            The total tax on last year’s return. Paying in at least that much (110% of it if last
            year’s income was over the limit below), in four equal installments, avoids the penalty
            whatever this year’s tax turns out to be — as long as last year’s return covered all
            twelve months.
          </InfoHint>
        }
      />

      <ChipGroup
        label={`Last year’s income over ${usd(RULES.priorYearAgiLimitCents.value)}?`}
        options={YES_NO}
        value={agiOver()}
        onChange={setAgiOver}
        hint={
          <InfoHint title="the higher limit" href="https://www.irs.gov/instructions/i2210">
            If last year’s adjusted gross income was over {usd(RULES.priorYearAgiLimitCents.value)}{' '}
            ({usd(RULES.priorYearAgiLimitSeparateCents.value)} if married filing separately), the
            safe harbor is {RULES.priorYearHighIncomePercent.value}% of last year’s tax instead of{' '}
            {RULES.priorYearPercent.value}%.
          </InfoHint>
        }
      />

      <ChipGroup
        label="Did you owe no tax at all last year?"
        options={YES_NO}
        value={noTax()}
        onChange={setNoTax}
        hint={
          <InfoHint title="no tax last year" href="https://www.irs.gov/instructions/i2210">
            There’s no underpayment penalty if your total tax last year was zero, you were a US
            citizen or resident for the whole year, and the year covered twelve months.
          </InfoHint>
        }
      />

      <NumberField
        id="taxyear-expected"
        label="Tax you expect to owe this year (optional)"
        prefix="$"
        decimals={2}
        value={expected()}
        onInput={setExpected}
        onCommit={setExpected}
        hint={
          <InfoHint title="this year’s tax" href="https://www.irs.gov/instructions/i2210">
            Paying in {RULES.currentYearPercent.value}% of this year’s tax also avoids the penalty.
            It’s your estimate, so Bizlog uses the smaller of this and last year’s figure when you
            give both.
          </InfoHint>
        }
      />

      <NumberField
        id="taxyear-withholding"
        label="Tax withheld from other income this year (optional)"
        prefix="$"
        decimals={2}
        value={withholding()}
        onInput={setWithholding}
        onCommit={setWithholding}
        hint={
          <InfoHint title="withholding" href="https://www.irs.gov/instructions/i2210">
            Tax withheld from a job or other income counts toward what you’ve paid. It’s treated as
            paid in four equal parts on the installment dates unless you show otherwise.
          </InfoHint>
        }
      />

      <div class="field">
        <FieldLabel for="taxyear-notes">Notes (optional)</FieldLabel>
        <input
          id="taxyear-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={problems().length > 0}>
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
    </Sheet>
  )
}
