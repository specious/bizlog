import { titleOf } from '../lib/entry-types.js'
import { createSignal, For, Show, onCleanup } from 'solid-js'
import Icon from './Icon.jsx'
import { online, state, showToast } from '../lib/store.js'
import { buildBundlePart, planReceiptBundle } from '../lib/receipt-bundle.js'
import { saveBlob } from '../lib/download.js'
import { formatBytes } from '../lib/attachments.js'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

//
// A year's receipts as ZIP files, for handing over or keeping offline.
// First it looks (what exists, how big, and any entry whose file can't be
// found) and says so, before anything is downloaded. Then each part is built
// on request and saved by its own tap: a big year is several archives (see
// receipt-bundle.js), and phones only let a tap start a download.
//
// props: business, year, entries (the year's entries, from the Ledger).
//
export default function ReceiptBundle(props) {
  const [phase, setPhase] = createSignal('idle') // idle | planning | planned
  const [plan, setPlan] = createSignal(null)
  const [status, setStatus] = createSignal('')
  const [error, setError] = createSignal(null)
  // { index, done, total, bytes } while a part is being built.
  const [building, setBuilding] = createSignal(null)
  // Parts built and waiting to be saved: index -> { blob, filename, failed }
  const [ready, setReady] = createSignal({})
  const [saved, setSaved] = createSignal(new Set())
  let controller = null
  onCleanup(() => controller?.abort())

  const reachable = () => online() && state.signedIn
  const withReceipts = () => props.entries.filter((e) => e.hasEvidence).length

  async function look() {
    controller = new AbortController()
    setError(null)
    setPhase('planning')
    try {
      setPlan(
        await planReceiptBundle(props.business, props.entries, {
          signal: controller.signal,
          onStatus: setStatus,
        }),
      )
      setReady({})
      setSaved(new Set())
      setPhase('planned')
    } catch (err) {
      setPhase('idle')
      if (err.name !== 'AbortError') setError(err.message)
    }
  }

  async function build(index) {
    controller = new AbortController()
    setError(null)
    setBuilding({ index, done: 0, total: 0, bytes: 0 })
    try {
      const part = await buildBundlePart(props.business, props.year, plan(), index, {
        signal: controller.signal,
        onProgress: (p) => setBuilding({ index, ...p }),
      })
      setReady({ ...ready(), [index]: part })
      if (part.failed.length > 0) {
        showToast(
          `${plural(part.failed.length, 'file', 'files')} couldn’t be downloaded — listed in the archive`,
          'error',
        )
      }
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message)
    }
    setBuilding(null)
  }

  function save(index) {
    const part = ready()[index]
    saveBlob(part.blob, part.filename)
    setSaved(new Set([...saved(), index]))
  }

  function cancel() {
    controller?.abort()
  }

  const partBytes = (index) =>
    plan().parts[index].reduce(
      (sum, g) => sum + plan().groups[g].files.reduce((s, f) => s + (Number(f.size) || 0), 0),
      0,
    )
  const partFiles = (index) =>
    plan().parts[index].reduce((sum, g) => sum + plan().groups[g].files.length, 0)

  return (
    <section class="card summary-card" aria-labelledby="bundle-title">
      <h2 id="bundle-title">Receipts for {props.year}</h2>

      <Show when={withReceipts() === 0}>
        <p class="hint">No entries in {props.year} have a receipt or file attached.</p>
      </Show>

      <Show when={withReceipts() > 0}>
        <p class="hint">
          Every file attached to {props.year}’s entries, in ZIP files named like they are in Drive —
          date, vendor and Entry ID — with an index.csv saying which belongs to which entry.
        </p>

        <Show when={!reachable()}>
          <p class="hint">
            <Icon name="wifi-off" /> Needs a connection and a Google sign-in to fetch the files from
            Drive.
          </p>
        </Show>

        <Show when={phase() === 'idle'}>
          <button
            type="button"
            class="btn btn-secondary btn-block"
            disabled={!reachable()}
            onClick={look}
          >
            <Icon name="folder" /> Check what’s there
          </button>
        </Show>

        <Show when={phase() === 'planning'}>
          <p class="hint create-progress" role="status" aria-live="polite">
            <span class="create-progress-icon">
              <Icon name="sync" />
            </span>{' '}
            {status() || 'Looking…'}
          </p>
          <button type="button" class="btn btn-secondary btn-block" onClick={cancel}>
            Cancel
          </button>
        </Show>

        <Show when={phase() === 'planned' && plan()}>
          <Show
            when={plan().groups.length > 0}
            fallback={<p class="hint">None of {props.year}’s receipts could be found in Drive.</p>}
          >
            <p>
              <strong>{plural(plan().totalFiles, 'file', 'files')}</strong> for{' '}
              {plural(plan().groups.length, 'entry', 'entries')}
              {plan().totalBytes > 0 ? ` — ${formatBytes(plan().totalBytes)}` : ''}
              {plan().parts.length > 1 ? `, in ${plan().parts.length} archives` : ''}.
            </p>
            <Show when={plan().parts.length > 1}>
              <p class="hint">
                That’s a lot for one download, so it’s split. Each archive holds whole entries.
              </p>
            </Show>

            <ul class="bundle-parts">
              <For each={plan().parts}>
                {(_, index) => (
                  <li class="bundle-part">
                    <span class="bundle-part-text">
                      <strong>
                        {plan().parts.length > 1
                          ? `Part ${index() + 1} of ${plan().parts.length}`
                          : 'Archive'}
                      </strong>
                      <span>
                        {plural(partFiles(index()), 'file', 'files')}
                        {partBytes(index()) > 0 ? ` · ${formatBytes(partBytes(index()))}` : ''}
                        <Show when={ready()[index()]?.failed.length > 0}>
                          {' '}
                          · {ready()[index()].failed.length} not downloaded
                        </Show>
                      </span>
                    </span>

                    <Show
                      when={ready()[index()]}
                      fallback={
                        <Show
                          when={building()?.index === index()}
                          fallback={
                            <button
                              type="button"
                              class="btn btn-secondary"
                              disabled={building() !== null || !reachable()}
                              onClick={() => build(index())}
                            >
                              Prepare
                            </button>
                          }
                        >
                          <span class="bundle-progress" role="status">
                            {building().done} of {building().total}
                          </span>
                          <button type="button" class="btn btn-secondary" onClick={cancel}>
                            Cancel
                          </button>
                        </Show>
                      }
                    >
                      <button type="button" class="btn btn-primary" onClick={() => save(index())}>
                        <Icon name="download" /> {saved().has(index()) ? 'Save again' : 'Save'}
                      </button>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>

          <Show when={plan().missing.length > 0}>
            <div class="receipt-note" role="note">
              <Icon name="alert" />
              <span>
                {plural(plan().missing.length, 'entry has', 'entries have')} a file that can’t be
                fetched, and {plan().missing.length === 1 ? 'is' : 'are'} listed in the first
                archive’s MISSING.txt:{' '}
                {plan()
                  .missing.slice(0, 3)
                  .map(
                    (m) =>
                      `${m.entry.type === 'mileage' ? 'a trip' : titleOf(m.entry)} (${m.reason})`,
                  )
                  .join('; ')}
                {plan().missing.length > 3 ? '…' : ''}
              </span>
            </div>
          </Show>

          <button
            type="button"
            class="btn btn-secondary btn-block"
            onClick={look}
            disabled={building() !== null}
          >
            Check again
          </button>
        </Show>

        <Show when={error()}>
          <p class="repair-error" role="alert">
            <Icon name="alert" /> {error()}
          </p>
        </Show>
      </Show>
    </section>
  )
}
