import { Show } from 'solid-js'
import Icon from './Icon.jsx'

const ACTION_LABEL = {
  'sign-in': 'Sign in',
  sync: 'Sync now',
  retry: 'Retry all',
  repair: 'Fix this',
}

//
// The always-there answer to "is my stuff getting sent?" at the top of the
// home screen: one line saying what state things are in and — when
// something's in the way — why, with the single button that fixes it. The
// text part opens the activity panel, which has the full story.
//
// `info` is a describeSync() result; the caller owns what the buttons do.
//
export default function SyncStatus(props) {
  return (
    <div class="sync-status" data-tone={props.info.tone}>
      <button
        type="button"
        class="sync-status-main"
        onClick={props.onOpen}
        aria-label={`${props.info.title}. ${props.info.detail}. Open sync details`}
      >
        <span class="sync-status-icon">
          <Icon name={props.info.icon} />
        </span>
        <span class="sync-status-text">
          <strong>{props.info.title}</strong>
          <span>{props.info.detail}</span>
        </span>
        <span class="sync-status-more">
          <Icon name="chevron-right" />
        </span>
      </button>
      <Show when={props.info.action}>
        <button
          type="button"
          class="sync-status-btn"
          onClick={() => props.onAction(props.info.action)}
        >
          {ACTION_LABEL[props.info.action]}
        </button>
      </Show>
    </div>
  )
}
