import { createSignal } from 'solid-js'

//
// Putting Bizlog on a device's home screen or desktop as an app of its own.
//
// What the browsers allow differs, and the page can't see most of it:
//   - Chrome, Edge, Brave (where it's offered), Samsung Internet and other
//     Chromium browsers tell the page when the app can be installed
//     (`beforeinstallprompt`), and let it open the install dialog from a tap.
//   - Safari, on an iPhone, an iPad or a Mac, and Firefox on a computer never
//     say so and can't be asked: it's the browser's own menu, or nothing.
//   - Whether the event ever arrives isn't promised: it waits on the browser's
//     own checks, it isn't sent for an app that's already installed, and a
//     browser can decline for reasons it doesn't give.
// So the button appears only when the browser has said it can be pressed, and
// otherwise the person is told where their browser keeps its own install
// command. Nothing here depends on the event arriving.
//
// The pure parts are tested; the listeners at the bottom are the thin part that
// touches the browser.
//

// Which kind of device this is, for what to tell someone to tap.
export function platformOf({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  // An iPad asks for the desktop site and says it's a Mac; a Mac has no touch screen.
  const ipadAsMac = /Mac/i.test(platform || userAgent) && maxTouchPoints > 1
  if (/iPhone|iPad|iPod/i.test(userAgent) || ipadAsMac) return 'ios'
  if (/Android/i.test(userAgent)) return 'android'
  return 'desktop'
}

//
// What to show: 'installed' (already running as an app, so nothing to offer),
// 'prompt' (the browser has said the button will work) or 'manual' (explain).
// `installed` is a standalone window or an `appinstalled` since the page opened.
//
export function installMode({ standalone = false, installed = false, canPrompt = false } = {}) {
  if (standalone || installed) return 'installed'
  return canPrompt ? 'prompt' : 'manual'
}

// Where this kind of device keeps the command, in a sentence or two.
export function manualSteps(platform) {
  switch (platform) {
    case 'ios':
      return 'Tap the Share icon in Safari’s toolbar (or in your browser’s menu), then choose Add to Home Screen.'
    case 'android':
      return 'Open your browser’s ⋮ menu and choose Install app, or Add to Home screen.'
    default:
      return 'In Chrome, Edge or Brave, look for the install icon at the right end of the address bar, or for Install Bizlog in the browser’s menu. In Safari on a Mac, choose File → Add to Dock. Firefox on a computer can’t install web apps.'
  }
}

// --- the browser's side -------------------------------------------------------

const [promptEvent, setPromptEvent] = createSignal(null)
const [installedNow, setInstalledNow] = createSignal(false)
const [standalone, setStandalone] = createSignal(false)

// Whether this page is running as an installed app (a window of its own) and
// not as a tab: the browsers report it as a display mode, and Safari on iOS
// by its own `navigator.standalone`.
function runningAsApp() {
  try {
    const modes = ['standalone', 'window-controls-overlay', 'fullscreen']
    return (
      modes.some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches) ||
      navigator.standalone === true
    )
  } catch {
    return false
  }
}

export const installState = () => ({
  mode: installMode({
    standalone: standalone(),
    installed: installedNow(),
    canPrompt: promptEvent() !== null,
  }),
  platform: platformOf({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  }),
})

//
// Listens for the browser's word on installing. Called once, before the app is
// drawn: the event can arrive as soon as the page has loaded, and one that
// arrives before anything is listening is gone. Keeping the event is what lets
// a button, shown later and somewhere else, use it.
//
export function watchInstall() {
  setStandalone(runningAsApp())
  const display = window.matchMedia?.('(display-mode: standalone)')
  display?.addEventListener?.('change', () => setStandalone(runningAsApp()))

  window.addEventListener('beforeinstallprompt', (event) => {
    // Without this the browser shows its own small banner, and the event
    // can't be used later: it's ours to use from the button.
    event.preventDefault()
    setPromptEvent(event)
  })
  // However it happened: our button, the address bar, the browser's menu.
  window.addEventListener('appinstalled', () => {
    setPromptEvent(null)
    setInstalledNow(true)
  })
}

//
// Opens the browser's install dialog. It can be used once per event: after the
// person answers, the event is spent whatever they said, and the browser sends
// a new one when it's ready to (for a dismissal, not always soon), so the
// button gives way to the manual steps in the meantime. Resolves to
// 'accepted', 'dismissed' or 'unavailable' (no event, or the browser refused).
//
export async function promptInstall() {
  const event = promptEvent()
  if (!event) return 'unavailable'
  setPromptEvent(null)
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed'
  } catch {
    return 'unavailable'
  }
}

// --- the home screen's invitation can be put away -------------------------------

const DISMISSED_KEY = 'bizlog.installInviteDismissed'

export function inviteDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissInvite() {
  try {
    localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // Not remembered: it's offered again next visit, which is harmless.
  }
}
