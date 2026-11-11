import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'

const realDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
afterEach(() => {
  if (realDescriptor) Object.defineProperty(globalThis, 'navigator', realDescriptor)
  else delete globalThis.navigator
})

function withNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true })
}

// Each test gets its own copy of the module, since it only asks once per load.
let n = 0
const fresh = () => import(`../src/lib/persist-storage.js?copy=${++n}`)

test('asks the browser to keep the data and reports its answer', async () => {
  let asked = 0
  withNavigator({
    storage: { persisted: async () => false, persist: async () => (asked++, true) },
  })
  const { requestPersistentStorage } = await fresh()
  assert.equal(await requestPersistentStorage(), true)
  assert.equal(asked, 1)
})

test('does not ask again once it has asked', async () => {
  let asked = 0
  withNavigator({
    storage: { persisted: async () => false, persist: async () => (asked++, false) },
  })
  const { requestPersistentStorage } = await fresh()
  await requestPersistentStorage()
  await requestPersistentStorage()
  assert.equal(asked, 1)
})

test('does not ask when the data is already protected', async () => {
  let asked = 0
  withNavigator({ storage: { persisted: async () => true, persist: async () => (asked++, true) } })
  const { requestPersistentStorage } = await fresh()
  assert.equal(await requestPersistentStorage(), true)
  assert.equal(asked, 0)
})

test('a browser without the feature, or one that throws, is no problem', async () => {
  withNavigator({})
  assert.equal(await (await fresh()).requestPersistentStorage(), false)
  withNavigator({
    storage: {
      persist: async () => {
        throw new Error('denied')
      },
    },
  })
  assert.equal(await (await fresh()).requestPersistentStorage(), false)
})
