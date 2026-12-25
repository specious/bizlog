import { get, set, del, entries, createStore } from 'idb-keyval'
import { createSignal } from 'solid-js'
import { requestPersistentStorage } from './persist-storage.js'

//
// Where the Catch up list lives: on this device, in the browser's own storage,
// like drafts and entries waiting to send. A card is a receipt or a statement
// line the person is bringing in, with its files (see catch-up.js); it can wait
// days, across closing the app, and nothing in it is in the Sheet until it's
// saved through its form. So a card is never discarded by anything but the
// person's own choice, and one that can't be stored says so instead of seeming
// to have been kept.
//
// Beside the cards, a small record per statement line the person has dealt
// with, so a second export of an overlapping stretch doesn't ask again:
//   left out   they chose not to bring it in (not a business purchase)
//   done       a card made from it was saved
// A line that's in the list is found from its card.
//
const store = createStore('bizlog-catchup', 'cards')

const cardKey = (id) => `card:${id}`
const markKey = (businessId, key) => `left-out:${businessId}:${key}`
const doneKey = (businessId, key) => `done:${businessId}:${key}`

// How many cards the current business has waiting, for the home screen. Kept by
// refreshCatchUpCount, which whatever changes the list calls.
export const [catchUpCount, setCatchUpCount] = createSignal(0)

async function all() {
  return (await entries(store)).map(([key, value]) => ({ key, value }))
}

// The cards of one business, in the order they were brought in.
export async function listCards(businessId) {
  return (await all())
    .filter(({ key, value }) => key.startsWith('card:') && value.businessId === businessId)
    .map(({ value }) => value)
    .sort((a, b) => a.order - b.order || String(a.createdAt).localeCompare(String(b.createdAt)))
}

export async function refreshCatchUpCount(businessId) {
  try {
    setCatchUpCount(businessId ? (await listCards(businessId)).length : 0)
  } catch {
    setCatchUpCount(0)
  }
}

export const getCard = (id) => get(cardKey(id), store)
// Writes a card as it stands, new or not (see catch-up-cards.js).
export const saveCard = (card) => set(cardKey(card.id), card, store)

//
// Adds cards. One at a time, so that if storage fills up part-way the ones
// already stored are kept and the error says how far it got — it throws an Error
// with `stored` (how many went in) and the reason.
//
export async function addCards(cards) {
  let stored = 0
  try {
    for (const card of cards) {
      await set(cardKey(card.id), card, store)
      stored++
    }
  } catch (err) {
    const failure = new Error(
      stored === 0
        ? `Couldn’t keep these on your device: ${err?.message || err}`
        : `Kept ${stored} of ${cards.length} on your device, then ran out of room: ${err?.message || err}`,
      { cause: err },
    )
    failure.stored = stored
    throw failure
  } finally {
    if (stored > 0) requestPersistentStorage()
  }
  return stored
}

//
// Changes a card (what was typed into its form, say). A card that's gone — saved
// or removed while this was in flight — is not brought back: null.
//
export async function updateCard(id, patch) {
  const current = await get(cardKey(id), store)
  if (!current) return null
  const next = { ...current, ...patch }
  await set(cardKey(id), next, store)
  return next
}

//
// Takes a card off the list. `leftOut` (for a statement line the person said
// isn't for the business) also remembers the line, so importing the statement
// again doesn't ask about it. Returns the card that was removed, or null.
//
export async function removeCard(id, { leftOut = false } = {}) {
  const card = await get(cardKey(id), store)
  if (!card) return null
  // A line of a statement or a row of a mileage log is remembered by its key; a
  // photo or a repeated drive has none.
  if (leftOut && card.origin?.key) {
    await set(markKey(card.businessId, card.origin.key), card.origin.key, store)
  }
  await del(cardKey(id), store)
  return card
}

// Empties a business's list. The lines it held are not remembered as left out:
// they're as if never brought in, so the statement can be imported again.
export async function clearCards(businessId) {
  const cards = await listCards(businessId)
  for (const card of cards) await del(cardKey(card.id), store)
  return cards.length
}

// --- when a business goes ---------------------------------------------------------

// Every business with a card waiting.
export async function cardBusinessIds() {
  return (await all())
    .filter(({ key }) => key.startsWith('card:'))
    .map(({ value }) => value.businessId)
}

async function forgetKeys(prefixes) {
  const doomed = (await all()).filter(({ key }) => prefixes.some((p) => key.startsWith(p)))
  for (const { key } of doomed) await del(key, store)
}

// The lines logged from statements were logged to a Sheet that's being left.
export const forgetLoggedLines = (businessId) => forgetKeys([`done:${businessId}:`])

// Everything kept for a business that's being removed: its cards and their
// files, and what's remembered about its statement lines.
export async function forgetCatchUp(businessId) {
  await clearCards(businessId)
  await forgetKeys([`done:${businessId}:`, `left-out:${businessId}:`])
}

// --- statement lines left out ----------------------------------------------------------

// The keys of a business's statement lines and log rows already in the list.
export async function queuedKeys(businessId) {
  const keys = new Set()
  for (const card of await listCards(businessId)) {
    if (card.origin?.key) keys.add(card.origin.key)
  }
  return keys
}

export const leftOutKeys = (businessId) => keysAfter(`left-out:${businessId}:`)
export const doneKeys = (businessId) => keysAfter(`done:${businessId}:`)

export async function markDone(businessId, key) {
  await set(doneKey(businessId, key), key, store)
}

async function keysAfter(prefix) {
  return new Set(
    (await all())
      .filter(({ key }) => key.startsWith(prefix))
      .map(({ key }) => key.slice(prefix.length)),
  )
}

export async function markLeftOut(businessId, keys) {
  for (const key of keys) await set(markKey(businessId, key), key, store)
}

// Lines that are being brought in after all are no longer "left out".
export async function unmarkLeftOut(businessId, keys) {
  for (const key of keys) await del(markKey(businessId, key), store)
}
