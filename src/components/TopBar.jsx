import { For, Show } from 'solid-js'
import { state, setActiveBusinessId } from '../lib/store.js'
import Icon from './Icon.jsx'

const MODE_TITLE = {
  configuration: 'Configuration',
  ledger: 'Ledger',
  summary: 'Year summary',
  catchup: 'Catch up',
}

// The gradient stops are styled from CSS (see .brand-stop-*) rather than
// set as attributes, since an SVG presentation attribute can't read a
// custom property and the mark has to follow the light/dark theme.
function BrandMark() {
  return (
    <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="brand-grad" x1="0" y1="0" x2="1" y2="1">
          <stop class="brand-stop-a" offset="0" />
          <stop class="brand-stop-b" offset="1" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#brand-grad)" />
      <path
        d="M9 10.5h10M9 16h14M9 21.5h8"
        stroke="var(--accent-ink)"
        stroke-width="2.6"
        stroke-linecap="round"
        fill="none"
      />
      <circle cx="23.5" cy="10.5" r="2.3" fill="var(--accent-ink)" />
    </svg>
  )
}

//
// Three distinct modes, not a toggle: "Ledger" always means "go to the
// ledger," "Configuration" always means "go to configuration," the back
// arrow always means "return to the app." Nothing shares one control for
// two directions, so there's no ambiguity about which way a tap will take
// you.
//
// The whole bar is a single row at every width: the wordmark, the
// business picker, and the two nav buttons. The nav buttons spell out
// their labels whenever there's room; on a phone (see .nav-label) they
// fall back to icon-only, with the name kept in aria-label/title, because
// ~360px can't hold both labels next to the picker without truncating the
// active business.
//
// This bar is navigation only, deliberately. A "N pending" sync control
// used to live here too, and it left the business name no room — that
// notice lives on the home screen instead (see SyncNotice).
//
export default function TopBar(props) {
  function handleBusinessChange(e) {
    const val = e.target.value
    if (val === '__add__') {
      props.onOpenConfiguration()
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
              aria-label="Back to Bizlog"
            >
              <Icon name="back" />
            </button>
            <h1 class="topbar-title">{MODE_TITLE[props.mode]}</h1>
            <BrandMark />
          </>
        }
      >
        <div class="brand">
          <BrandMark />
          <div class="brand-text">
            <h1 class="brand-name">
              Biz<span>log</span>
            </h1>
            <p class="brand-tag">Tax compliant expense log</p>
          </div>
        </div>

        <Show when={state.businesses.length > 0}>
          <div class="biz-switch">
            <span class="biz-dot" aria-hidden="true" />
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
            <span class="biz-caret">
              <Icon name="chevron-down" />
            </span>
          </div>
        </Show>

        <nav class="topbar-nav" aria-label="Sections">
          <Show when={state.businesses.length > 0}>
            <button
              class="nav-btn"
              type="button"
              onClick={props.onOpenLedger}
              aria-label="Ledger"
              title="Ledger"
            >
              <Icon name="ledger" />
              <span class="nav-label">Ledger</span>
            </button>
          </Show>
          <Show when={state.businesses.length > 0}>
            <button
              class="nav-btn"
              type="button"
              onClick={props.onOpenSummary}
              aria-label="Summary"
              title="Year summary"
            >
              <Icon name="summary" />
              <span class="nav-label">Summary</span>
            </button>
          </Show>
          <button
            class="nav-btn"
            type="button"
            onClick={props.onOpenConfiguration}
            aria-label="Configuration"
            title="Configuration"
          >
            <Icon name="config" />
            <span class="nav-label">Configuration</span>
          </button>
        </nav>
      </Show>
    </header>
  )
}
