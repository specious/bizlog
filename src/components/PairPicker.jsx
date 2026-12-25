import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import Icon from './Icon.jsx'
import LocalFilesViewer from './LocalFilesViewer.jsx'
import { rankCandidates } from '../lib/pairing.js'
import { formatDateShort, formatMoney } from '../lib/format.js'

const PAGE = 6
const SEARCH_FROM = 9

//
// Choosing the other half of a purchase from the Catch up list: on a receipt's
// card, the line of a statement it paid; on a line's card, its receipt. Closed
// until asked for. The likeliest are first (see rankCandidates), from whatever
// the form has in it now.
//
// props: pair { mode: 'line' | 'receipt', cards, thumbs, onPick(card) },
// amount and date as the form has them.
//
export default function PairPicker(props) {
  const lines = () => props.pair.mode === 'line'
  const listId = createUniqueId()
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal('')
  const [shown, setShown] = createSignal(PAGE)
  const [picking, setPicking] = createSignal(false)
  const [viewing, setViewing] = createSignal(null)

  const ranked = createMemo(() =>
    rankCandidates(props.pair.cards, { amount: props.amount, date: props.date }),
  )
  const found = createMemo(() => {
    const q = query().trim().toLowerCase()
    if (!q) return ranked()
    return ranked().filter(({ card }) =>
      `${card.data.vendor ?? ''} ${card.data.amount ?? ''} ${card.data.notes ?? ''} ${card.origin.name}`
        .toLowerCase()
        .includes(q),
    )
  })

  const title = (card) => card.data.vendor || card.origin.name

  async function pick(card) {
    if (picking()) return
    setPicking(true)
    await props.pair.onPick(card)
    setPicking(false)
  }

  return (
    <div class="pair">
      <button
        type="button"
        class="btn btn-secondary btn-block"
        aria-expanded={open()}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={lines() ? 'sheet' : 'image'} />
        {lines()
          ? `Match a line on your statement (${props.pair.cards.length})`
          : `Attach a receipt from your list (${props.pair.cards.length})`}
      </button>

      <Show when={open()}>
        <div class="pair-panel" id={listId}>
          <p class="hint">
            {lines()
              ? 'Pick the line that paid this receipt. The two become one card, with the line’s date and amount filled in.'
              : 'Pick the receipt for this line. The two become one card, with the receipt attached.'}
          </p>
          <Show when={props.pair.cards.length >= SEARCH_FROM}>
            <input
              class="pair-search"
              type="text"
              inputmode="search"
              aria-label={lines() ? 'Find a line' : 'Find a receipt'}
              placeholder={lines() ? 'Find by name or amount' : 'Find a receipt'}
              value={query()}
              onInput={(e) => {
                setQuery(e.target.value)
                setShown(PAGE)
              }}
            />
          </Show>
          <ul class="pair-list">
            <For each={found().slice(0, shown())}>
              {({ card, sameAmount }) => (
                <li class="pair-row">
                  <Show when={!lines()}>
                    <button
                      type="button"
                      class="catchup-thumb pair-thumb"
                      onClick={() => setViewing(card)}
                      aria-label={`View ${card.origin.name}`}
                    >
                      <Show when={props.pair.thumbs[card.id]} fallback={<Icon name="file" />}>
                        <img src={props.pair.thumbs[card.id]} alt="" />
                      </Show>
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="pair-pick"
                    disabled={picking()}
                    onClick={() => pick(card)}
                  >
                    <span class="pair-main">
                      <span class="pair-name">{title(card)}</span>
                      <span class="pair-sub">
                        {card.data.date ? formatDateShort(card.data.date) : 'No date yet'}
                        <Show when={sameAmount}>{' · Same amount'}</Show>
                      </span>
                    </span>
                    <Show when={Number(card.data.amount) > 0}>
                      <span class="pair-amount">{formatMoney(card.data.amount)}</span>
                    </Show>
                  </button>
                </li>
              )}
            </For>
          </ul>
          <Show when={found().length === 0}>
            <p class="hint" role="status">
              Nothing matches.
            </p>
          </Show>
          <Show when={found().length > shown()}>
            <button type="button" class="text-btn" onClick={() => setShown((n) => n + PAGE * 4)}>
              Show more ({found().length - shown()} left)
            </button>
          </Show>
        </div>
      </Show>

      <Show when={viewing()} keyed>
        {(card) => (
          <LocalFilesViewer files={card.files ?? []} release onClose={() => setViewing(null)} />
        )}
      </Show>
    </div>
  )
}
