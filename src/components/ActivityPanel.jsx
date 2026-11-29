import { createSignal, createEffect, onCleanup, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import { session, online, queue, lastAttempt, showToast } from '../lib/store.js'
import { activityTick, clearActivity, listActivity } from '../lib/activity.js'
import { buildReport, formatAgo, formatClock } from '../lib/sync-status.js'
import { BUILD } from '../lib/build.js'

const LEVEL_ICON = { info: 'check', warn: 'alert', error: 'alert' }
const ACTION_LABEL = {
  'sign-in': 'Sign in',
  sync: 'Sync now',
  retry: 'Retry all',
  repair: 'Fix this',
}

// Reads "after logging an entry" etc. in the "Last attempt" row.
const TRIGGER_TEXT = {
  startup: 'at launch',
  'sign-in': 'after signing in',
  online: 'when the connection came back',
  logged: 'after logging an entry',
  foreground: 'when the app was reopened',
  manual: 'from Sync now',
  retry: 'from Retry',
  recovered: 'after your Drive files came back',
}

function sessionText(s, now) {
  if (s.state === 'ok') {
    const minutes = s.expiresAt ? Math.round((s.expiresAt - now) / 60000) : 0
    return minutes > 0 ? `Signed in · renews in about ${minutes} min` : 'Signed in'
  }
  const why = s.error ? ` (${s.error})` : ''
  return (s.state === 'expired' ? 'Session expired' : 'Not signed in') + why
}

//
// Everything the app knows about whether it's syncing, in one place: the
// state of the connection, the Google session and the queue, then the
// running record of what's been tried and what happened. For the person
// who wants to see what's going on — and, via "Copy report", for sending
// the same picture to whoever is helping them.
//
export default function ActivityPanel(props) {
  const [events, setEvents] = createSignal([])
  // Re-evaluated every few seconds so "renews in 12 min" doesn't go stale
  // while the panel is open.
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 15000)
  onCleanup(() => clearInterval(timer))

  createEffect(() => {
    activityTick()
    listActivity().then(setEvents)
  })

  async function copyReport() {
    const text = buildReport({
      ctx: props.ctx(),
      session: session(),
      queue: queue(),
      events: events(),
      version: BUILD,
    })
    try {
      await navigator.clipboard.writeText(text)
      showToast('Report copied')
    } catch {
      showToast("Couldn't copy — your browser blocked it", 'error')
    }
  }

  const attempt = () => lastAttempt()

  return (
    <Sheet title="Sync & activity" onClose={props.onClose}>
      <dl class="kv">
        <div>
          <dt>Connection</dt>
          <dd>
            <span class="kv-dot" classList={{ 'is-on': online() }} />
            {online() ? 'Online' : 'Offline'}
          </dd>
        </div>
        <div>
          <dt>Google</dt>
          <dd>
            <span class="kv-dot" classList={{ 'is-on': session().state === 'ok' }} />
            {sessionText(session(), now())}
          </dd>
        </div>
        <div>
          <dt>On this device</dt>
          <dd>
            {queue().pending + queue().syncing} waiting · {queue().failed} failed
          </dd>
        </div>
        <div>
          <dt>Last attempt</dt>
          <dd>
            <Show when={attempt()} fallback="None yet this session">
              {formatClock(attempt().at)} · {TRIGGER_TEXT[attempt().trigger] || attempt().trigger}
              <span class="kv-sub">{attempt().result}</span>
            </Show>
          </dd>
        </div>
        <div>
          <dt>Last success</dt>
          <dd>
            {queue().lastSyncedAt ? formatAgo(queue().lastSyncedAt, now()) : 'None on this device'}
          </dd>
        </div>
      </dl>

      <Show when={props.info().action}>
        <button
          type="button"
          class="btn btn-primary btn-block"
          onClick={() => props.onAction(props.info().action)}
        >
          {ACTION_LABEL[props.info().action]}
        </button>
      </Show>

      <h3 class="panel-heading">Activity</h3>
      <Show
        when={events().length > 0}
        fallback={
          <p class="empty-hint">Nothing recorded yet. Events appear here as they happen.</p>
        }
      >
        <ol class="act-list">
          <For each={events()}>
            {(event) => (
              <li class="act-item" data-level={event.level}>
                <span class="act-icon">
                  <Icon name={LEVEL_ICON[event.level]} />
                </span>
                <span class="act-message">{event.message}</span>
                <time class="act-time" datetime={event.at} title={event.at}>
                  {formatClock(event.at)}
                </time>
              </li>
            )}
          </For>
        </ol>
      </Show>

      <div class="button-row">
        <button type="button" class="btn btn-secondary" onClick={copyReport}>
          <Icon name="copy" /> Copy report
        </button>
        <button type="button" class="btn btn-secondary" onClick={clearActivity}>
          Clear
        </button>
      </div>
    </Sheet>
  )
}
