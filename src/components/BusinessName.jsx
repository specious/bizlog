import { createEffect, createResource, createSignal, For, onMount, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { online, showToast, state, updateBusiness } from '../lib/store.js'
import { logActivity } from '../lib/activity.js'
import {
  checkNewName,
  describeOutcome,
  lookAtFiles,
  planIsReady,
  planRename,
  renameBusinessFiles,
} from '../lib/rename-business.js'

//
// A business's name in the list, which turns into a box to rename it in place.
//
// The name is also what the business's folder and Sheet are called in Drive, so
// they're renamed with it — and the box says so, with the exact names, from the
// moment it opens. What it will do is worked out from what Drive says those two
// are called right now (see planRename): a folder or Sheet the person has named
// themselves is shown as staying as it is, rather than renamed behind their
// back. Rename stays off until Drive has been looked at, so what's described is
// what happens.
//
// Where the typed name and "which business is being renamed" live is up to the
// owner (props.editing, props.draft…), not in here: a sync that brings in a
// change to the list replaces this row, and a half-typed name must survive that.
//
// props: business, editing, draft, onDraft(text), onStart(), onStop().
//
export default function BusinessName(props) {
  let editButton
  let wasEditing = false

  // Back to the pencil when the box closes, so keyboard focus isn't dropped.
  createEffect(() => {
    const editing = props.editing
    if (wasEditing && !editing) queueMicrotask(() => editButton?.focus())
    wasEditing = editing
  })

  return (
    <Show
      when={props.editing}
      fallback={
        <div class="business-name">
          <strong>{props.business.name}</strong>
          <button
            type="button"
            class="icon-btn business-rename-btn"
            ref={editButton}
            onClick={props.onStart}
            aria-label={`Rename ${props.business.name}`}
            title="Rename"
          >
            <Icon name="edit" />
          </button>
        </div>
      }
    >
      <RenameBox {...props} />
    </Show>
  )
}

// What each outcome says about one of the two, after its label ("Folder …").
const LINE = {
  rename: (t) => (
    <>
      “{t.from}” → <strong>“{t.to}”</strong>
    </>
  ),
  done: (t) => <>is already called “{t.to}”</>,
  custom: (t) => (
    <>
      is called “{t.current}”, not “{t.from}”, so it’s left as it is
    </>
  ),
  trashed: () => <>is in Drive’s trash, so it isn’t renamed</>,
  missing: () => <>can’t be found in Drive, so it isn’t renamed</>,
  unknown: () => <>couldn’t be looked at just now</>,
}

function RenameBox(props) {
  const [working, setWorking] = createSignal(false)
  const [error, setError] = createSignal(null)
  let input

  const canAsk = () => state.signedIn && online()
  // What's in Drive, looked at as the box opens, and again if the connection or
  // the sign-in comes back. Without either there's nobody to ask, so nothing is.
  const [found, { refetch }] = createResource(
    () => canAsk() && props.business.id,
    () => lookAtFiles(props.business),
  )
  const unreachable = () =>
    Boolean(found.error) ||
    (Boolean(found()) && Object.values(found()).some((c) => c.state === 'unknown'))

  const check = () => checkNewName(props.draft, props.business, state.businesses)
  const changed = () => Boolean(check().name) && check().name !== props.business.name
  const plan = () =>
    canAsk() && found() && changed() && !check().error
      ? planRename(props.business, check().name, found())
      : null
  const willRename = () => Boolean(plan()?.some((t) => t.action === 'rename'))
  const canSave = () => !working() && plan() !== null && planIsReady(plan())

  onMount(() => {
    input?.focus()
    input?.select()
  })

  async function save() {
    if (!canSave()) return
    const business = props.business
    const { name } = check()
    setError(null)
    setWorking(true)
    let done
    try {
      done = await renameBusinessFiles(business, name)
    } catch (err) {
      setError(err.message)
      setWorking(false)
      return
    }
    try {
      updateBusiness(business.id, { name })
    } catch (err) {
      // Drive is renamed but this device's list isn't. Trying again finds the
      // Drive names already right and only has this left to do.
      setError(
        `The Drive files were renamed, but this device couldn’t save the new name (${err.message}). Try again.`,
      )
      setWorking(false)
      return
    }
    const outcome = describeOutcome(done)
    logActivity('info', `Renamed “${business.name}” to “${name}”${outcome ? ` (${outcome})` : ''}`)
    showToast(`Renamed to “${name}”${outcome ? ` — ${outcome}` : ''}`)
    props.onStop()
  }

  function onKeyDown(e) {
    // Enter that picks a character in an input method isn't a request to save.
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape' && !working()) {
      props.onStop()
    }
  }

  const noteId = `rename-note-${props.business.id}`

  return (
    <div class="business-rename">
      <div class="field">
        <input
          ref={input}
          type="text"
          aria-label={`New name for ${props.business.name}`}
          aria-describedby={noteId}
          aria-invalid={check().error ? 'true' : undefined}
          autocomplete="off"
          value={props.draft}
          disabled={working()}
          onInput={(e) => props.onDraft(e.currentTarget.value)}
          onKeyDown={onKeyDown}
        />
      </div>

      <div class="rename-note" id={noteId}>
        <Show when={check().error}>
          <p class="field-error" role="alert">
            {check().error}
          </p>
        </Show>

        <Show
          when={canAsk()}
          fallback={
            <p class="hint">
              {state.signedIn
                ? 'You’re offline — go online to rename. '
                : 'Sign in with Google to rename. '}
              The folder and Sheet in your Google Drive are renamed with it.
            </p>
          }
        >
          <Show
            when={plan()}
            fallback={
              <p class="hint">
                <Show
                  when={unreachable()}
                  fallback={
                    <>
                      The folder and Sheet in your Google Drive are renamed with it.
                      {found.loading ? ' Checking them…' : ' Type a new name to see which.'}
                    </>
                  }
                >
                  Couldn’t look at your Drive files.{' '}
                  <button type="button" class="text-btn" onClick={refetch}>
                    Try again
                  </button>
                </Show>
              </p>
            }
          >
            {(steps) => (
              <>
                <p class="hint">
                  {willRename() ? 'Renamed in your Google Drive too:' : 'In your Google Drive:'}
                </p>
                <ul class="rename-plan">
                  <For each={steps()}>
                    {(t) => (
                      <li data-action={t.action}>
                        <Icon name={t.role} />
                        <span>
                          <strong class="rename-label">{t.label}</strong> {LINE[t.action](t)}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
                <p class="hint">
                  <Show when={willRename()} fallback="Only the name in Bizlog changes.">
                    Anyone you’ve shared them with sees the new names. Links, receipts and entries
                    aren’t affected.
                  </Show>
                  <Show when={!planIsReady(steps())}>
                    {' '}
                    <button type="button" class="text-btn" onClick={refetch}>
                      Check again
                    </button>
                  </Show>
                </p>
              </>
            )}
          </Show>
        </Show>

        <Show when={error()}>
          <p class="repair-error" role="alert">
            <Icon name="alert" /> {error()}
          </p>
        </Show>
      </div>

      <div class="button-row">
        <button type="button" class="btn btn-primary" disabled={!canSave()} onClick={save}>
          {working() ? 'Renaming…' : 'Rename'}
        </button>
        <button type="button" class="btn btn-secondary" disabled={working()} onClick={props.onStop}>
          Cancel
        </button>
      </div>
    </div>
  )
}
