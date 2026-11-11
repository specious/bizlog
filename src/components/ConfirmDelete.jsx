import { createSignal, createResource, For, Show } from 'solid-js'
import ConfirmDialog from './ConfirmDialog.jsx'
import { deleteCopy } from '../lib/delete-copy.js'
import { inspectEvidence } from '../lib/evidence.js'
import { state, online } from '../lib/store.js'

//
// The confirmation every "delete this entry" button opens — one place for
// the wording (see delete-copy.js) so the three screens that can delete an
// entry can't drift apart.
//
// When the entry has files in Drive it also carries the keep-or-delete
// switch. It starts on keep, which is how deleting has always behaved and
// can't lose anything; turning it on moves the files to Drive's trash, and
// the text underneath changes to say exactly what that means. The switch is
// only offered for files Bizlog can vouch for (see inspectEvidence), and
// only once Drive has been asked — an answer of "couldn't check" leaves the
// files alone rather than guessing.
//
// props: situation, noun, business, type ('expense' | 'mileage'),
// evidenceUrl (the entry's link to its files, if any),
// onConfirm({ trashFiles }), onClose.
//
export default function ConfirmDelete(props) {
  const [trash, setTrash] = createSignal(false)

  // Asked once, when the dialog opens. Not asked at all when there's nothing
  // to ask about, or when Drive can't be reached (see `unreachable`).
  const unreachable = () => !state.signedIn || !online()
  const [found] = createResource(
    () => Boolean(props.evidenceUrl) && !unreachable(),
    async (go) => {
      if (!go) return null
      try {
        return await inspectEvidence(props.business, {
          type: props.type,
          evidenceUrl: props.evidenceUrl,
        })
      } catch {
        return { state: 'unavailable' }
      }
    },
  )

  // The files' side of the story, in the shape delete-copy.js speaks.
  const files = () => {
    if (!props.evidenceUrl) return null
    if (unreachable()) return { phase: 'unavailable' }
    const f = found()
    if (found.loading || !f) return { phase: 'checking' }
    if (f.state === 'ok') {
      return {
        phase: 'ok',
        count: f.files.length,
        name: f.files[0]?.name,
        trash: trash(),
      }
    }
    if (f.state === 'none') return null
    return { phase: f.state, reason: f.reason }
  }

  const canChoose = () => files()?.phase === 'ok'
  const checking = () => files()?.phase === 'checking'
  const copy = () => deleteCopy(props.situation, props.noun, files())

  // What the switch says about itself. Short on purpose, so the row is the
  // same height whichever it is.
  const switchNote = () => {
    switch (files()?.phase) {
      case 'checking':
        return 'Checking Drive…'
      case 'unavailable':
        return 'Can’t check them right now — they stay.'
      case 'foreign':
        return 'Not Bizlog’s to delete — they stay.'
      case 'gone':
        return 'Already gone or in the trash.'
      default:
        return trash()
          ? 'On — the files are deleted along with the entry.'
          : 'Off — the files stay in Drive.'
    }
  }

  return (
    <ConfirmDialog
      title={copy().title}
      tone="danger"
      confirmLabel={
        trash() && canChoose() ? `${copy().confirmLabel} and trash files` : copy().confirmLabel
      }
      busyLabel={copy().busyLabel}
      onConfirm={() => props.onConfirm({ trashFiles: trash() && canChoose() })}
      onClose={props.onClose}
    >
      <p>{copy().lead}</p>

      {/* Present from the first frame for any entry with files in Drive, and
          disabled until Drive has answered, so the dialog doesn't change
          shape under the person's eyes. */}
      <Show when={props.evidenceUrl}>
        <label
          class="switch-row"
          data-on={(trash() && canChoose()) || undefined}
          data-disabled={!canChoose() || undefined}
        >
          <input
            type="checkbox"
            role="switch"
            class="switch-input"
            checked={trash() && canChoose()}
            disabled={!canChoose()}
            onChange={(e) => setTrash(e.currentTarget.checked)}
          />
          <span class="switch-track" aria-hidden="true" />
          <span class="switch-label">
            <strong>Also move its files to the Drive trash</strong>
            <span>{switchNote()}</span>
          </span>
        </label>
      </Show>

      <ul class="confirm-points">
        <For each={copy().points}>{(point) => <li>{point}</li>}</For>
        {/* Stands in for the line about the files until it's known. */}
        <Show when={checking()}>
          <li class="confirm-skeleton" aria-hidden="true">
            <span />
            <span />
          </li>
        </Show>
      </ul>
    </ConfirmDialog>
  )
}
