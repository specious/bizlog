import { getCard, removeCard, saveCard, updateCard } from './catch-up-store.js'
import { pairCards, separateCards } from './pairing.js'

//
// Changing a card on the Catch up list from the Catch up screen: keeping it as
// it's filled in, and making a receipt's and a statement line's one. Apart from
// catch-up-store.js so that the app's first load, which only counts the cards,
// doesn't carry it.
//

// --- a receipt and its statement line -----------------------------------------------------

//
// Makes one card of a receipt's and a statement line's (see pairing.js), at
// `order` in the list. The merged card is written before the other is taken off,
// so a failure in between leaves a card too many and never one too few. Returns
// it, or null if either has gone.
//
export async function pairStored(receiptId, lineId, { order }) {
  const receipt = await getCard(receiptId)
  const line = await getCard(lineId)
  if (!receipt || !line) return null
  const merged = pairCards(receipt, line, { order })
  await saveCard(merged)
  await removeCard(receipt.id)
  return merged
}

// Takes a pairing back. Returns { receipt, line }, or null if there was none.
export async function separateStored(id) {
  const merged = await getCard(id)
  if (!merged?.receipt) return null
  const cards = separateCards(merged)
  await saveCard(cards.receipt)
  await saveCard(cards.line)
  return cards
}

// --- keeping a card as it's filled in ------------------------------------------------------

const SAVE_DELAY_MS = 400

const sameFiles = (a, b) => a.length === b.length && a.every((file, i) => file === b[i])

//
// Keeps what's typed into a card's form on the card as it goes, the way a new
// entry keeps a draft (see drafts.js): a phone may discard the page at any
// time. Same shape as a draft saver. Nothing is written until something differs
// from how the form opened, so looking at a card doesn't change it. `flush` and
// `clear` resolve once what was being written has been.
//
export function createCardSaver(card, { onError } = {}) {
  let latest = null
  let opened = null
  let changed = false
  let stopped = false
  let timer = null
  let writing = Promise.resolve()

  async function write({ data, files }) {
    try {
      await updateCard(card.id, { data, files })
    } catch (err) {
      // Files are the likely cause (no room): keep what was typed without them.
      await updateCard(card.id, { data }).catch(() => {})
      onError?.(err)
    }
  }

  function flush() {
    clearTimeout(timer)
    if (stopped || !latest) return writing
    changed ||= JSON.stringify(latest.data) !== opened || !sameFiles(latest.files, card.files ?? [])
    if (!changed) return writing
    const snapshot = latest
    latest = null
    writing = writing.then(() => write(snapshot))
    return writing
  }

  return {
    save(snapshot) {
      if (stopped) return
      opened ??= JSON.stringify(snapshot.data)
      latest = snapshot
      clearTimeout(timer)
      timer = setTimeout(flush, SAVE_DELAY_MS)
    },
    flush,
    // Nothing is written after this: the card has been saved or removed, or is
    // about to be changed from outside the form.
    clear() {
      stopped = true
      clearTimeout(timer)
      latest = null
      return writing
    },
  }
}
