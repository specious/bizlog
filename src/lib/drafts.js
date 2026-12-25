import { get, set, del, entries, createStore } from 'idb-keyval'

//
// A form that's half filled in is something the person has already put effort
// into, and the page it's on can vanish under them: the phone gives the
// browser's memory to the camera app while a receipt is being photographed,
// the app is swiped away, a new version loads, something crashes. So what's
// typed (and the files attached) is kept on this device as they go, and the
// form comes back as they left it — until they save it or throw it away.
//
// One draft per business and kind of entry. Only new entries have drafts;
// editing one already logged starts from the entry itself.
//
const store = createStore('bizlog-drafts', 'drafts')

const SAVE_DELAY_MS = 400

const keyOf = (businessId, kind) => `${businessId}:${kind}`

export async function loadDraft(businessId, kind) {
  try {
    return (await get(keyOf(businessId, kind), store)) ?? null
  } catch {
    // Storage that won't answer shouldn't stand between someone and a blank form.
    return null
  }
}

export async function clearDraft(businessId, kind) {
  try {
    await del(keyOf(businessId, kind), store)
  } catch {
    // Nothing more to do; at worst the draft is offered once more.
  }
}

// The most recently touched draft of a business no older than `maxAgeMs`, or
// null — what to reopen when the app starts and finds the person mid-entry.
export async function latestDraft(businessId, maxAgeMs, now = Date.now()) {
  try {
    const mine = (await entries(store))
      .map(([, record]) => record)
      .filter((r) => r.businessId === businessId && now - Date.parse(r.updatedAt) <= maxAgeMs)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    return mine[0] ?? null
  } catch {
    return null
  }
}

const draftsOf = async (businessId) =>
  (await entries(store)).filter(([, record]) => record.businessId === businessId)

// How many half-filled forms are kept for a business, and forgetting them.
export async function countDrafts(businessId) {
  return (await draftsOf(businessId)).length
}

export async function clearDrafts(businessId) {
  for (const [key] of await draftsOf(businessId)) await del(key, store)
}

async function writeDraft(businessId, kind, { data, files, empty }) {
  if (empty) return clearDraft(businessId, kind)
  const record = {
    businessId,
    kind,
    updatedAt: new Date().toISOString(),
    data,
    files,
    filesDropped: false,
  }
  try {
    await set(keyOf(businessId, kind), record, store)
  } catch {
    // Often the files: storage can be full, or refuse a file this big. What was
    // typed is worth keeping on its own, and the record says the files weren't.
    try {
      await set(
        keyOf(businessId, kind),
        { ...record, files: [], filesDropped: files.length > 0 },
        store,
      )
    } catch {
      // Not even that; the form simply isn't backed up.
    }
  }
}

//
// What a form uses to keep its draft: `save(snapshot)` after every change
// (written a moment later, so typing isn't a write per keystroke), `flush()`
// to write at once — called when the page is hidden, which is the last chance
// before a phone may discard it — and `clear()` when the entry is saved or
// thrown away. A snapshot is { data, files, empty }.
//
export function createDraftSaver(businessId, kind) {
  let timer = null
  let latest = null
  let cleared = false

  const flush = async () => {
    clearTimeout(timer)
    timer = null
    if (cleared || !latest) return
    const snapshot = latest
    latest = null
    await writeDraft(businessId, kind, snapshot)
  }

  return {
    save(snapshot) {
      if (cleared) return
      latest = snapshot
      clearTimeout(timer)
      timer = setTimeout(flush, SAVE_DELAY_MS)
    },
    flush,
    // Nothing is written after this, including a save already waiting.
    async clear() {
      cleared = true
      clearTimeout(timer)
      timer = null
      latest = null
      await clearDraft(businessId, kind)
    },
    // Start keeping drafts again after a clear (the form's "Start over").
    resume() {
      cleared = false
    },
  }
}
