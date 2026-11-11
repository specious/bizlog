import { createSignal, createResource, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import FieldLabel from './FieldLabel.jsx'
import { state, online, showToast } from '../lib/store.js'
import {
  ROLES,
  describeShareError,
  isEmail,
  loadAccess,
  normalizeEmail,
  shareBusiness,
  stopSharing,
} from '../lib/sharing.js'

const ROLE_WORD = {
  owner: 'Owner',
  writer: 'Can edit',
  fileOrganizer: 'Can organize',
  organizer: 'Can organize',
  commenter: 'View and comment',
  reader: 'View only',
}

//
// Giving someone — an accountant, mostly — access to a business's records:
// the business's Drive folder, so the Sheet, the receipts, and anything added
// later. It shows who already has access (with a way to end it), and says in
// plain words what sharing includes, because "share this folder" is easy to say
// yes to without thinking about the receipts in it.
//
// Only viewing and commenting can be given here (see sharing.js for why), and
// Google emails the person an invitation. Ending access is immediate and can be
// undone by sharing again, so it asks only once.
//
export default function ShareBusiness(props) {
  const [email, setEmail] = createSignal('')
  const [role, setRole] = createSignal('reader')
  const [message, setMessage] = createSignal('')
  const [sharing, setSharing] = createSignal(false)
  const [error, setError] = createSignal(null)
  const [removing, setRemoving] = createSignal(null)

  const reachable = () => online() && state.signedIn
  const [access, { refetch }] = createResource(
    () => reachable() && props.business.id,
    async (go) => (go ? loadAccess(props.business) : null),
  )

  const folderUrl = () => `https://drive.google.com/drive/folders/${props.business.driveFolderId}`
  const mine = () => normalizeEmail(state.profile?.email)
  const valid = () => isEmail(email()) && normalizeEmail(email()) !== mine()
  const already = () =>
    access()?.people.some((p) => normalizeEmail(p.email) === normalizeEmail(email()))

  async function share(e) {
    e.preventDefault()
    if (!valid() || sharing()) return
    setSharing(true)
    setError(null)
    try {
      await shareBusiness(props.business, {
        email: email(),
        role: role(),
        message: message(),
      })
      showToast(`Shared with ${normalizeEmail(email())} — Google emailed them an invitation`)
      setEmail('')
      setMessage('')
      refetch()
    } catch (err) {
      setError(describeShareError(err))
    }
    setSharing(false)
  }

  async function remove() {
    try {
      await stopSharing(removing())
    } catch (err) {
      throw new Error(describeShareError(err), { cause: err })
    }
    showToast(`${removing().email || removing().name} no longer has access`)
    refetch()
  }

  return (
    <Sheet
      title={`Share ${props.business.name}`}
      dirty={!sharing() && (email().trim() !== '' || message().trim() !== '')}
      onClose={props.onClose}
    >
      <p class="remove-lead">
        Give your accountant access to this business’s records in Google Drive — they don’t need
        Bizlog.
      </p>
      <ul class="confirm-points">
        <li>
          They can open the <strong>Sheet</strong> and every <strong>receipt</strong> in this
          business’s folder, including ones you add later.
        </li>
        <li>They can’t see your other businesses or anything else in your Drive.</li>
        <li>You can end their access here at any time.</li>
      </ul>

      <Show when={!reachable()}>
        <p class="repair-error">
          <Icon name="wifi-off" /> Sharing needs a connection and a Google sign-in.
        </p>
      </Show>

      <Show when={reachable()}>
        <h3 class="panel-heading">Who has access</h3>
        <Show when={access.loading}>
          <p class="hint">Checking…</p>
        </Show>
        <Show when={access.error}>
          <p class="repair-error" role="alert">
            <Icon name="alert" /> {describeShareError(access.error)}{' '}
            <button type="button" class="text-btn" onClick={refetch}>
              Try again
            </button>
          </p>
        </Show>
        <Show when={access()}>
          <Show when={access().anyone}>
            <p class="repair-error" role="note">
              <Icon name="alert" /> Anyone with the link can open this folder (
              {ROLE_WORD[access().anyone]?.toLowerCase()}). Change that in Google Drive if it isn’t
              what you want.
            </p>
          </Show>
          <ul class="access-list">
            <For each={access().people}>
              {(person) => (
                <li class="access-row">
                  <span class="access-who">
                    <strong>{person.name || person.email}</strong>
                    <Show when={person.name && person.email}>
                      <span>{person.email}</span>
                    </Show>
                  </span>
                  <span class="access-role">{ROLE_WORD[person.role] ?? person.role}</span>
                  <Show when={!person.owner}>
                    <button
                      type="button"
                      class="icon-btn icon-btn-danger"
                      aria-label={`Remove access for ${person.email || person.name}`}
                      title="Remove access"
                      onClick={() => setRemoving(person)}
                    >
                      <Icon name="trash" />
                    </button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>

        <h3 class="panel-heading">Add someone</h3>
        <form class="share-form" onSubmit={share}>
          <div class="field">
            <FieldLabel for="share-email">Their email address</FieldLabel>
            <input
              id="share-email"
              type="text"
              inputmode="email"
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              placeholder="accountant@example.com"
              value={email()}
              onInput={(e) => setEmail(e.target.value)}
            />
            <Show when={email().trim() !== '' && normalizeEmail(email()) === mine()}>
              <span class="hint">That’s you — you already have access.</span>
            </Show>
            <Show when={already()}>
              <span class="hint">
                They already have access. Sharing again changes what they can do.
              </span>
            </Show>
          </div>

          <fieldset class="remove-choices">
            <legend class="visually-hidden">What they can do</legend>
            <For each={Object.entries(ROLES)}>
              {([id, info]) => (
                <label class="remove-choice" data-selected={role() === id || undefined}>
                  <input
                    type="radio"
                    name="share-role"
                    checked={role() === id}
                    onChange={() => setRole(id)}
                  />
                  <span class="remove-choice-body">
                    <strong>{info.label}</strong>
                    <span>{info.hint}</span>
                  </span>
                </label>
              )}
            </For>
          </fieldset>

          <div class="field">
            <FieldLabel for="share-message">Message (optional)</FieldLabel>
            <input
              id="share-message"
              type="text"
              placeholder="e.g. my records for 2026"
              value={message()}
              onInput={(e) => setMessage(e.target.value)}
            />
          </div>

          <Show when={error()}>
            <p class="repair-error" role="alert">
              <Icon name="alert" /> {error()}
            </p>
          </Show>
          <button type="submit" class="btn btn-primary btn-block" disabled={!valid() || sharing()}>
            {sharing() ? 'Sharing…' : 'Share'}
          </button>
        </form>
      </Show>

      <p class="hint">
        Prefer Google’s own sharing screen?{' '}
        <a href={folderUrl()} target="_blank" rel="noopener noreferrer">
          Open the folder in Drive
        </a>
        .
      </p>

      <Show when={removing()}>
        <ConfirmDialog
          title={`Remove ${removing().email || removing().name}’s access?`}
          tone="danger"
          confirmLabel="Remove access"
          busyLabel="Removing…"
          onConfirm={remove}
          onClose={() => setRemoving(null)}
        >
          <p>They can no longer open {props.business.name}’s Sheet or receipts in Google Drive.</p>
          <ul class="confirm-points">
            <li>Nothing is deleted — your records are untouched.</li>
            <li>Files they already downloaded are theirs to keep.</li>
            <li>You can share it with them again whenever you like.</li>
          </ul>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
