import { For, Show } from 'solid-js'
import { state, setActiveBusinessId } from '../lib/store.js'

const MODE_TITLE = { settings: 'Settings', ledger: 'Ledger' }

//
// Three distinct modes, not a toggle: "Settings" always means "go to
// settings," "Ledger" always means "go to the ledger," the back arrow
// always means "return to the app." Nothing shares one control for two
// directions, so there's no ambiguity about which way a tap will take
// you. Both nav buttons are spelled out rather than icon-only — an
// unlabeled glyph was flagged as unclear to a first-time user during
// testing: an icon a returning user reads instantly costs a new user a
// guess.
//
// This bar is navigation only, deliberately. A "N pending" sync control
// used to live here too, and with the nav buttons spelled out it left
// ~60px for the business name on a 390px phone — the active business
// truncated to "Acme …" exactly when something was waiting to sync.
// That notice lives on the home screen instead (see SyncNotice).
//
export default function TopBar(props) {
  function handleBusinessChange(e) {
    const val = e.target.value
    if (val === '__add__') {
      props.onOpenSettings()
      return
    }
    setActiveBusinessId(val)
  }

  return (
    <header class="topbar">
      <Show
        when={props.mode === 'home'}
        fallback={
          <>
            <button
              class="icon-btn back-btn"
              type="button"
              onClick={props.onBack}
              aria-label="Back to BizLog"
            >
              ←
            </button>
            <h1 class="topbar-title">{MODE_TITLE[props.mode]}</h1>
          </>
        }
      >
        <div class="topbar-brand">
          <Show when={state.businesses.length > 0} fallback={<h1 class="brand-name">BizLog</h1>}>
            <h1 class="sr-only">BizLog</h1>
            <select
              class="business-select"
              aria-label="Active business"
              value={state.activeBusinessId || ''}
              onChange={handleBusinessChange}
            >
              <For each={state.businesses}>
                {(b) => (
                  <option value={b.id}>
                    {b.emoji ? `${b.emoji} ` : ''}
                    {b.name}
                  </option>
                )}
              </For>
              <option value="__add__">+ Add business…</option>
            </select>
          </Show>
        </div>

        <div class="topbar-actions">
          <Show when={state.businesses.length > 0}>
            <button class="icon-btn nav-text-btn" type="button" onClick={props.onOpenLedger}>
              Ledger
            </button>
          </Show>
          <button class="icon-btn nav-text-btn" type="button" onClick={props.onOpenSettings}>
            Settings
          </button>
        </div>
      </Show>
    </header>
  )
}
