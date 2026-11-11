//
// A dialog that fades out as it leaves, the way it faded in.
//
// Solid takes a dialog out of the page the moment whatever owns it stops
// showing it, and what owns it is a dozen different screens. So instead of
// keeping the real dialog around for the exit, a lookalike is: when the dialog
// goes, a copy of how it looked is put on the page, can't be touched, fades,
// and removes itself. The real one is gone at once, so everything it was
// holding — focus, the page behind it, the history entry — is released at the
// moment it closes rather than a fraction of a second after.
//
// Called with the dialog's outermost element (the backdrop, or the viewer).
//

const LEAVE_MS = 220

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

// A copy doesn't carry what's typed into a field, what a canvas has drawn, or
// how far something is scrolled — none of them are in the markup.
function copyLiveState(from, to) {
  const fromAll = [from, ...from.querySelectorAll('*')]
  const toAll = [to, ...to.querySelectorAll('*')]
  fromAll.forEach((src, i) => {
    const dst = toAll[i]
    if (!dst) return
    if (src instanceof HTMLInputElement) {
      if (src.type === 'checkbox' || src.type === 'radio') dst.checked = src.checked
      else dst.setAttribute('value', src.value)
    } else if (src instanceof HTMLTextAreaElement) {
      dst.textContent = src.value
    } else if (src instanceof HTMLSelectElement) {
      dst.selectedIndex = src.selectedIndex
    } else if (src instanceof HTMLCanvasElement && src.width > 0 && src.height > 0) {
      try {
        dst.getContext('2d')?.drawImage(src, 0, 0)
      } catch {
        // Tainted or too large to copy: the copy just shows blank.
      }
    }
    if (src.scrollTop > 0) dst.dataset.scrollTop = String(src.scrollTop)
  })
}

export function fadeOut(el) {
  if (!el || reducedMotion()) return
  try {
    const ghost = el.cloneNode(true)
    ghost.removeAttribute('id')
    for (const node of ghost.querySelectorAll('[id]')) node.removeAttribute('id')
    // Nothing in a copy can be reached by tab, a screen reader or a tap.
    ghost.setAttribute('aria-hidden', 'true')
    ghost.setAttribute('inert', '')
    ghost.classList.add('is-leaving')
    copyLiveState(el, ghost)
    document.body.appendChild(ghost)
    for (const node of ghost.querySelectorAll('[data-scroll-top]')) {
      node.scrollTop = Number(node.dataset.scrollTop)
    }
    if (ghost.dataset.scrollTop) ghost.scrollTop = Number(ghost.dataset.scrollTop)
    // Not waiting on animationend alone: a copy that never animates (a
    // stylesheet that didn't load, a hidden tab) must not stay on the page.
    setTimeout(() => ghost.remove(), LEAVE_MS + 80)
  } catch {
    // A dialog that just disappears is what this app did before; never worse.
  }
}
