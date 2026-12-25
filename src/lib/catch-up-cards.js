import { updateCard } from './catch-up-store.js'

//
// Keeping a card on the Catch up list as it's filled in. Apart from
// catch-up-store.js so that the app's first load, which only counts the cards,
// doesn't carry it.
//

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
