import { createResource, onMount, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { listEntries } from '../lib/outbox.js'
import { listPendingEdits } from '../lib/pending-edits.js'
import { logActivity } from '../lib/activity.js'
import { showToast } from '../lib/store.js'
import { buildCrashReport, describeUnsent } from '../lib/crash.js'
import { BUILD } from '../lib/build.js'

// What's on this device and not yet in the Sheet, or null if it can't be read —
// the crash notice then makes no claim about numbers.
async function unsentCounts() {
  try {
    const [entries, edits] = await Promise.all([listEntries(), listPendingEdits()])
    return {
      entries: entries.filter((e) => e.status !== 'synced').length,
      changes: edits.length,
    }
  } catch {
    return null
  }
}

//
// What replaces a screen (or the whole app) that threw. Says what happened in
// plain words, whether anything entered is at risk (see crash.js), and offers
// a way on: try the screen again, go home, or reload. The error itself goes to
// the activity log, where "Copy report" picks it up, and can be copied here.
//
// scope: 'app' (nothing else is working), 'screen' (the top bar still is), or
// 'form' (shown in place of an entry form).
//
export default function CrashNotice(props) {
  const [counts] = createResource(unsentCounts)

  onMount(() => {
    console.error('Bizlog crashed', props.error)
    logActivity(
      'error',
      `Something broke on screen (${props.scope}) — ${props.error?.name || 'Error'}: ${props.error?.message ?? props.error}`,
    )
  })

  async function copyDetails() {
    const report = buildCrashReport(props.error, {
      userAgent: navigator.userAgent,
      path: window.location.pathname,
      version: BUILD,
    })
    try {
      await navigator.clipboard.writeText(report)
      showToast('Details copied')
    } catch {
      showToast('Couldn’t copy — the details are in Sync & activity', 'error')
    }
  }

  return (
    <div class="empty-state crash-notice" role="alert">
      <Icon name="alert" />
      <h2>{props.scope === 'app' ? 'Bizlog hit a problem' : 'This screen hit a problem'}</h2>
      <p>
        <Show when={!counts.loading} fallback="Checking what’s on this device…">
          {describeUnsent(counts())}
        </Show>
      </p>
      <Show when={props.scope === 'form'}>
        <p class="hint">
          What you’d typed was saved as you went, and comes back when you reopen it.
        </p>
      </Show>
      <div class="crash-actions">
        <Show
          when={props.scope === 'app'}
          fallback={
            <button class="btn btn-primary" type="button" onClick={props.onRetry}>
              {props.scope === 'form' ? 'Close' : 'Try again'}
            </button>
          }
        >
          <button class="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            Reload Bizlog
          </button>
        </Show>
        <Show when={props.scope === 'screen'}>
          <button class="btn btn-secondary" type="button" onClick={props.onHome}>
            Go to the home screen
          </button>
        </Show>
        <button class="btn btn-secondary" type="button" onClick={copyDetails}>
          Copy details
        </button>
      </div>
    </div>
  )
}
