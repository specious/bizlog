//
// Entries waiting to be sent live in this browser's own storage, and by
// default a browser may clear that when the device is short on space — iOS
// Safari also does it to sites that haven't been opened for a while. For
// an entry that hasn't reached the Sheet yet that would be the only copy
// gone. Asking for persistent storage tells the browser this data must not
// be cleared without the person's say-so. Whether it's granted is the
// browser's decision (Chrome and Safari decide on their own, from use and
// from the app being installed; Firefox asks), so this asks once per page
// load, after something worth keeping has just been saved, and is never
// allowed to get in the way.
//
let asked = false

export async function requestPersistentStorage() {
  if (asked) return false
  asked = true
  try {
    const storage = navigator.storage
    if (!storage?.persist) return false
    if (await storage.persisted?.()) return true
    return await storage.persist()
  } catch {
    return false
  }
}
