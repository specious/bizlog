import { createSignal } from 'solid-js'

//
// Whether the screen is phone-sized, for the places where a phone gets a
// different layout and not only different sizes (see EntryCard). The same width
// the stylesheet's phone section switches at.
//
const query = globalThis.window?.matchMedia?.('(max-width: 719px)')

const [compact, setCompact] = createSignal(Boolean(query?.matches))
// Turning a phone, or resizing a window, changes which layout applies.
query?.addEventListener?.('change', (e) => setCompact(e.matches))

export { compact }
