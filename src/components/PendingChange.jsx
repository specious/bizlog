import { createSignal, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import { showToast } from '../lib/store.js'
import { cancelPendingEdit, keepMineOverSheet } from '../lib/pending-edits.js'
import { fieldChanges } from '../lib/pending-overlay.js'

//
// A change made while the Sheet couldn't be reached, and where it stands: what
// it would do, why it hasn't happened, and what can be done about it. Opened
// from a row's badge in the Ledger or on the home screen.
//
// Taking a change back is always possible. The one choice that overwrites
// anything is "Keep my version" on a conflict — someone changed the row in the
// Sheet after this edit was made — and that one asks first and says what it
// replaces.
//
// props: record (see pending-edits.js), entry (the row as shown), business,
// onClose, onChanged (something was decided: refresh), onSync (try sending now).
//
export default function PendingChange(props) {
  const record = () => props.record
  const [confirming, setConfirming] = createSignal(null) // 'discard' | 'keep-mine'

  const isDelete = () => record().op === 'delete'
  const conflict = () => record().status === 'conflict'
  const gone = () => conflict() && record().conflict?.gone
  const mine = () =>
    isDelete() ? [] : fieldChanges(record().type, record().baseline.fields, record().fields)
  // What changed in the Sheet meanwhile, against what the edit started from.
  const theirs = () =>
    conflict() && record().conflict?.current
      ? fieldChanges(record().type, record().baseline.fields, record().conflict.current)
      : []

  async function discard() {
    await cancelPendingEdit(record().businessId, record().entryId)
    showToast(isDelete() ? 'Delete taken back' : 'Change discarded')
    props.onChanged()
    props.onClose()
  }

  async function keepMine() {
    await keepMineOverSheet(record().businessId, record().entryId)
    props.onChanged()
    props.onSync()
    props.onClose()
  }

  const title = () => {
    if (conflict()) return gone() ? 'Deleted in your Sheet' : 'Changed in your Sheet too'
    return isDelete() ? 'Delete waiting' : 'Change waiting'
  }

  return (
    <Sheet title={title()} onClose={props.onClose}>
      <p class="remove-lead">
        <strong>{record().label}</strong>
        {isDelete()
          ? ' is marked for deletion. Its row is removed from your Sheet when Bizlog can reach it.'
          : ' has a change that hasn’t reached your Sheet yet.'}
      </p>

      <Show when={!isDelete() && mine().length > 0}>
        <h3 class="panel-heading">Your change</h3>
        <dl class="kv">
          <For each={mine()}>
            {(c) => (
              <div>
                <dt>{c.label}</dt>
                <dd>
                  <span class="change-from">{c.from}</span> → {c.to}
                </dd>
              </div>
            )}
          </For>
          <Show when={record().files.length > 0}>
            <div>
              <dt>Files</dt>
              <dd>{record().files.length} to add</dd>
            </div>
          </Show>
        </dl>
      </Show>

      <Show when={conflict()}>
        <section class="detail-status" data-tone="warn">
          <span class="detail-status-icon">
            <Icon name="alert" />
          </span>
          <div class="detail-status-text">
            <strong>
              {gone()
                ? 'This entry was deleted from your Sheet'
                : 'The row was changed in your Sheet after you edited it'}
            </strong>
            <p>
              {gone()
                ? 'There’s no row left to change, so nothing was sent.'
                : 'Nothing was sent, so nothing of theirs was overwritten. Choose which version stands.'}
            </p>
          </div>
        </section>
        <Show when={theirs().length > 0}>
          <h3 class="panel-heading">In the Sheet now</h3>
          <dl class="kv">
            <For each={theirs()}>
              {(c) => (
                <div>
                  <dt>{c.label}</dt>
                  <dd>
                    <span class="change-from">{c.from}</span> → {c.to}
                  </dd>
                </div>
              )}
            </For>
          </dl>
        </Show>
      </Show>

      <Show when={record().status === 'error'}>
        <section class="detail-status" data-tone="error">
          <span class="detail-status-icon">
            <Icon name="alert" />
          </span>
          <div class="detail-status-text">
            <strong>Couldn’t send it</strong>
            <p class="is-error">{record().error}</p>
          </div>
        </section>
      </Show>

      <Show when={record().status === 'pending' || record().status === 'syncing'}>
        <p class="detail-note">
          <Icon name="clock" /> Saved on this device. It’s sent as soon as Bizlog can reach your
          Sheet.
        </p>
      </Show>

      <div class="detail-actions detail-actions-stack">
        <Show when={conflict() && !gone()}>
          <button
            type="button"
            class="btn btn-secondary"
            onClick={() => setConfirming('keep-mine')}
          >
            Keep my version
          </button>
          <button type="button" class="btn btn-primary" onClick={() => setConfirming('discard')}>
            Keep the Sheet’s version
          </button>
        </Show>
        <Show when={gone()}>
          <button type="button" class="btn btn-primary" onClick={() => setConfirming('discard')}>
            Discard my change
          </button>
        </Show>
        <Show when={!conflict()}>
          <button
            type="button"
            class="btn btn-primary"
            onClick={() => {
              props.onSync()
              props.onClose()
            }}
          >
            Send now
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            onClick={() => (isDelete() ? discard() : setConfirming('discard'))}
          >
            {isDelete() ? 'Undo the delete' : 'Discard this change'}
          </button>
        </Show>
      </div>

      <Show when={confirming() === 'discard'}>
        <ConfirmDialog
          title={conflict() ? 'Keep the Sheet’s version?' : 'Discard this change?'}
          tone="danger"
          confirmLabel={conflict() ? 'Discard my change' : 'Discard'}
          busyLabel="Discarding…"
          onConfirm={discard}
          onClose={() => setConfirming(null)}
        >
          <p>
            Your change{record().files.length > 0 ? ' (and the files waiting to be added)' : ''} is
            thrown away. The entry stays as it is in your Sheet.
          </p>
          <ul class="confirm-points">
            <li>This can’t be undone — you’d have to make the change again.</li>
          </ul>
        </ConfirmDialog>
      </Show>

      <Show when={confirming() === 'keep-mine'}>
        <ConfirmDialog
          title="Replace the Sheet’s version with yours?"
          tone="danger"
          confirmLabel="Keep my version"
          busyLabel="Saving…"
          onConfirm={keepMine}
          onClose={() => setConfirming(null)}
        >
          <p>Your change is sent, over what’s in the Sheet now.</p>
          <ul class="confirm-points">
            <Show when={theirs().length > 0}>
              <li>
                The changes shown under “In the Sheet now” are replaced:{' '}
                {theirs()
                  .map((c) => c.label.toLowerCase())
                  .join(', ')}
                .
              </li>
            </Show>
            <li>
              Google Sheets’ version history (File → Version history) keeps the row as it was, so it
              can be recovered from there.
            </li>
          </ul>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
