//
// What the screen shown after Bizlog hits a bug says and offers. The wording
// matters more than usual here: someone whose business records are in this app
// has just watched it break, and what they need to know is whether anything
// they entered is gone. So the sentence about it uses the real numbers, and
// only says what is true — an entry saved on this device stays there however
// the page dies. Pure, so it's tested.
//

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// `counts` is { entries, changes } — what's on this device and not yet in the
// Sheet — or null if the device couldn't be asked.
export function describeUnsent(counts) {
  if (!counts) {
    return 'Anything you’ve already saved is kept on this device and in your Sheet. Nothing is deleted when something like this happens.'
  }
  const { entries, changes } = counts
  if (entries === 0 && changes === 0) {
    return 'Everything you’ve saved is safe: nothing is waiting to be sent, and nothing was deleted.'
  }
  const waiting = [
    entries > 0 ? plural(entries, 'entry', 'entries') : null,
    changes > 0 ? plural(changes, 'change', 'changes') : null,
  ]
    .filter(Boolean)
    .join(' and ')
  return `Your ${waiting} still waiting to be sent ${entries + changes === 1 ? 'is' : 'are'} safe on this device and will go to your Sheet once Bizlog is running again. Nothing was deleted.`
}

// A plain-text report someone can paste into a message: what broke and where,
// without anything from the person's records.
export function buildCrashReport(
  error,
  { now = new Date(), userAgent = '', path = '', version = '' } = {},
) {
  const name = error?.name || 'Error'
  const message = String(error?.message ?? error ?? 'Unknown error')
  const stack = String(error?.stack ?? '')
    .split('\n')
    .slice(0, 12)
    .join('\n')
    .slice(0, 1500)
  return [
    `Bizlog crash report — ${now.toISOString()}`,
    `Version: ${version || 'unknown'}`,
    `Screen: ${path || 'unknown'}`,
    `Error: ${name}: ${message}`,
    `Browser: ${userAgent || 'unknown'}`,
    '',
    stack,
  ].join('\n')
}
