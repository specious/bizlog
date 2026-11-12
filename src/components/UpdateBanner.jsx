//
// A new version of Bizlog has been downloaded and is waiting. It isn't swapped
// in underneath someone (a page reloading mid-entry loses the entry, and the
// old page's lazy-loaded pieces stop matching the new files); it's offered
// here, and takes over when they tap it — or the next time the app is opened.
// Anything half typed is kept as a draft and comes back after the reload.
//
export default function UpdateBanner(props) {
  return (
    <div class="update-banner" role="status">
      <span>A new version of Bizlog is ready.</span>
      <button class="btn btn-primary" type="button" onClick={props.onUpdate}>
        Update now
      </button>
    </div>
  )
}
