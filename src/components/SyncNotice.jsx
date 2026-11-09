import Icon from './Icon.jsx'

//
// Shown on the home screen whenever anything is waiting to sync (pending,
// mid-sync, or failed). A full-width row of plain words rather than a
// compact control in the top bar, where it had to compete with the
// business name and navigation for ~390px of width — and where an
// unlabeled glyph had already proven unclear to a first-time user.
//
export default function SyncNotice(props) {
  return (
    <div class="sync-notice">
      <span class="sync-notice-text">
        <Icon name="sync" />
        {props.count} {props.count === 1 ? 'entry' : 'entries'} waiting to sync
      </span>
      <button class="sync-notice-btn" type="button" onClick={props.onSync}>
        Sync now
      </button>
    </div>
  )
}
