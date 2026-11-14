import { createResource, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'

//
// A screen that's loaded from its own file the first time it's opened, so the
// code for Configuration, the Ledger and the rest isn't part of what the home
// screen has to download and parse before it appears. (The installed app
// keeps every file on the device, so after the first visit this is instant
// and works offline too.)
//
// Solid's own lazy() remembers a failed load for good, which would make the
// crash notice's "Try again" useless after a dropped connection; this asks
// again each time the screen is mounted, and once more by itself first.
//
// With `quiet`, nothing is shown while the file arrives — for a dialog, where
// a "Loading…" line dropped into the page behind it would only be noise.
//
export function lazyScreen(load, { quiet = false } = {}) {
  return function LazyScreen(props) {
    const [screen] = createResource(() => load().catch(() => load()))
    return (
      <Show
        when={screen()}
        fallback={
          !quiet && (
            <div class="empty-state" role="status">
              <p>Loading…</p>
            </div>
          )
        }
      >
        {(module) => <Dynamic component={module().default} {...props} />}
      </Show>
    )
  }
}
