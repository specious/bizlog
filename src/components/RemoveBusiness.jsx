import { createSignal, createResource, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import { state, online, removeBusiness, showToast } from '../lib/store.js'
import { trashBusinessFiles } from '../lib/google-api.js'
import { forgetBusiness, unfinishedWork } from '../lib/business-data.js'
import { backupStats } from '../lib/backups.js'
import { formatBytes } from '../lib/attachments.js'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

//
// Taking a business out of Bizlog, with the one decision that matters put
// to the person plainly: what happens to its files in Google Drive. Keeping
// them is the default — it's the way back, and nothing is lost by choosing
// it. Moving them to the trash is offered, with what it means spelled out
// (it's Drive's trash, so it's recoverable for 30 days, but Bizlog stops
// tracking it either way).
//
// The business is only forgotten once Drive has done what was asked. If
// trashing fails, it stays listed, the reason is shown here, and trying
// again is safe.
//
// What's forgotten on this device (entries and changes not sent, Catch up cards,
// half-filled forms, receipt copies) is counted up front rather than described
// in the abstract, because that part can't be undone whichever choice is made.
//
export default function RemoveBusiness(props) {
  const business = () => state.businesses.find((b) => b.id === props.businessId)
  const [choice, setChoice] = createSignal('keep')
  const [working, setWorking] = createSignal(false)
  const [error, setError] = createSignal(null)

  const [local] = createResource(
    () => props.businessId,
    async (id) => ({ ...(await unfinishedWork(id)), copies: await backupStats(id) }),
  )

  const trashing = () => choice() === 'trash'
  const canTrash = () => state.signedIn && online()

  function close() {
    if (!working()) props.onClose()
  }

  async function confirm() {
    const b = business()
    setError(null)
    setWorking(true)
    try {
      if (trashing()) await trashBusinessFiles(b)
    } catch (err) {
      setError(`${err.message} Nothing was removed from Bizlog — you can try again.`)
      setWorking(false)
      return
    }
    try {
      removeBusiness(b.id)
    } catch (err) {
      // The device's storage refused the change, so the business is still
      // listed. Trashing is safe to repeat, so trying again is fine.
      setError(
        trashing()
          ? `The Drive files are in the trash, but this device couldn’t update its list of businesses (${err.message}). You can try again.`
          : `This device couldn’t update its list of businesses (${err.message}). You can try again.`,
      )
      setWorking(false)
      return
    }
    forgetBusiness(b.id).catch((err) => {
      // Best-effort cleanup — if it fails, a few orphaned local records
      // remain, harmless and invisible, but worth a trace for debugging.
      console.warn('Failed to clean up what was kept for a removed business', err)
    })
    showToast(
      trashing()
        ? `Removed “${b.name}” — its Drive files are in the trash`
        : `Removed “${b.name}” — its Drive files are untouched`,
    )
    props.onClose()
  }

  return (
    <Sheet title={`Remove ${business()?.name ?? 'business'}?`} onClose={close}>
      <Show when={business()}>
        <p class="remove-lead">
          Bizlog will stop tracking this business — on every device you use it on, since your list
          of businesses is kept in your Google Drive. Choose what happens to its folder and Sheet
          there:
        </p>

        <fieldset class="remove-choices">
          <legend class="visually-hidden">What to do with the Drive files</legend>

          <label class="remove-choice" data-selected={!trashing() || undefined}>
            <input
              type="radio"
              name="drive-files"
              checked={!trashing()}
              disabled={working()}
              onChange={() => setChoice('keep')}
            />
            <span class="remove-choice-icon" aria-hidden="true">
              <Icon name="folder" />
            </span>
            <span class="remove-choice-body">
              <strong>
                Keep the Drive files <em class="remove-tag">Recommended</em>
              </strong>
              <span>
                The folder, the Sheet and every receipt stay in your Drive exactly as they are.
                Nothing new will be added to them, and they keep using your Drive storage. You can
                link them to Bizlog again later from “Add a business”.
              </span>
            </span>
          </label>

          <label
            class="remove-choice"
            data-tone="danger"
            data-selected={trashing() || undefined}
            data-disabled={!canTrash() || undefined}
          >
            <input
              type="radio"
              name="drive-files"
              checked={trashing()}
              disabled={working() || !canTrash()}
              onChange={() => setChoice('trash')}
            />
            <span class="remove-choice-icon" aria-hidden="true">
              <Icon name="trash" />
            </span>
            <span class="remove-choice-body">
              <strong>Move the Drive files to the trash</strong>
              <span>
                The folder — with its Expenses and Trips folders, every receipt and the Sheet — goes
                to Google Drive’s trash. Drive empties its trash after 30 days; until then you can
                restore everything from Drive.
              </span>
              <Show when={!canTrash()}>
                <span class="remove-choice-note">
                  {state.signedIn
                    ? 'You’re offline — go online to use this.'
                    : 'Sign in with Google to use this.'}
                </span>
              </Show>
            </span>
          </label>
        </fieldset>

        <Show when={trashing()}>
          <div class="repair-note" data-tone="error">
            <Icon name="alert" />
            <div>
              <strong>Before you do this</strong>
              <p>
                Anything else kept in that folder goes with it, and anyone it’s shared with — your
                accountant, say — loses access. Receipts are part of your tax records, which are
                generally kept for at least three years after the return that uses them is filed;
                make sure you won’t need them.
              </p>
            </div>
          </div>
        </Show>

        <Show when={local()}>
          <div class="remove-device">
            <h3>Forgotten on this device</h3>
            <ul>
              <li>
                <Icon name="check" /> The business and its entries from this device’s list
              </li>
              <Show when={local().unsent > 0}>
                <li data-tone="warn">
                  <Icon name="alert" />
                  <span>
                    <strong>
                      {plural(local().unsent, 'entry that hasn’t', 'entries that haven’t')} been
                      sent yet
                    </strong>{' '}
                    {local().unsent === 1 ? 'is' : 'are'} discarded and will never reach the Sheet.
                  </span>
                </li>
              </Show>
              <Show when={local().changes > 0}>
                <li data-tone="warn">
                  <Icon name="alert" />
                  <span>
                    <strong>
                      {plural(local().changes, 'change', 'changes')} to logged entries, not sent
                      yet,
                    </strong>{' '}
                    {local().changes === 1 ? 'is' : 'are'} discarded. Your Sheet keeps what it has.
                    <Show when={local().changeFiles > 0}>
                      {' '}
                      That includes {plural(
                        local().changeFiles,
                        'receipt file',
                        'receipt files',
                      )}{' '}
                      added and not uploaded.
                    </Show>
                  </span>
                </li>
              </Show>
              <Show when={local().cards > 0}>
                <li data-tone="warn">
                  <Icon name="alert" />
                  <span>
                    <strong>{plural(local().cards, 'card', 'cards')} on your Catch up list</strong>{' '}
                    {local().cards === 1 ? 'is' : 'are'} discarded, with anything typed into{' '}
                    {local().cards === 1 ? 'it' : 'them'}
                    <Show when={local().cardFiles > 0}>
                      {' '}
                      and {plural(local().cardFiles, 'receipt file', 'receipt files')}
                    </Show>
                    .
                  </span>
                </li>
              </Show>
              <Show when={local().drafts > 0}>
                <li data-tone="warn">
                  <Icon name="alert" />
                  <span>
                    <strong>
                      {plural(local().drafts, 'form', 'forms')} you started and didn’t save
                    </strong>{' '}
                    {local().drafts === 1 ? 'is' : 'are'} discarded.
                  </span>
                </li>
              </Show>
              <Show when={local().copies.files > 0}>
                <li data-tone={trashing() ? 'warn' : undefined}>
                  <Icon name={trashing() ? 'alert' : 'check'} />
                  <span>
                    The on-device copies of {plural(local().copies.files, 'receipt', 'receipts')} (
                    {formatBytes(local().copies.bytes)}) are deleted.
                    <Show when={trashing()}>
                      {' '}
                      <strong>
                        Once Drive empties its trash, no copy of{' '}
                        {local().copies.files === 1 ? 'that receipt' : 'those receipts'} will exist
                        anywhere.
                      </strong>
                    </Show>
                  </span>
                </li>
              </Show>
            </ul>
          </div>
        </Show>

        <Show when={error()}>
          <p class="repair-error" role="alert">
            <Icon name="alert" /> {error()}
          </p>
        </Show>

        <div class="repair-actions remove-actions">
          <button
            type="button"
            class="btn btn-block"
            classList={{ 'btn-danger': trashing(), 'btn-danger-outline': !trashing() }}
            disabled={working() || !local()}
            onClick={confirm}
          >
            {working()
              ? 'Moving to the trash…'
              : trashing()
                ? 'Move to trash and remove'
                : 'Remove from Bizlog'}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-block"
            disabled={working()}
            onClick={close}
          >
            Cancel
          </button>
        </div>
      </Show>
    </Sheet>
  )
}
