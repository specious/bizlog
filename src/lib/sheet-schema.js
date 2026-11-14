//
// Bizlog reads and writes the Sheet by column position, and the Sheet is the
// person's own: they can sort it, add a column, or drag one somewhere else.
// A column that moved doesn't fail loudly — an amount lands under "Notes", the
// Ledger lists a date as a vendor, and a year summary adds up the wrong
// numbers. So before Bizlog writes to a tab (or reads one for the Ledger) its
// header row is compared with the one Bizlog expects. Pure, so it's tested.
//
// Three outcomes:
//   - ok       — every expected header is where it should be. Extra columns to
//                the right are the person's own and are left alone.
//   - upgrade  — the row is an older Bizlog's: the first columns match and the
//                newer ones are simply not there yet. Their headers are added;
//                nothing existing changes. When the person has put columns of
//                their own where the new ones go, `insert` says so: the new
//                columns are inserted ahead of theirs (which move right, with
//                their data and formulas), never written over them.
//   - mismatch — something is in the wrong place or missing from the middle.
//                Nothing is written, and the person is told which column.
//

const same = (a, b) =>
  String(a ?? '')
    .trim()
    .toLowerCase() ===
  String(b ?? '')
    .trim()
    .toLowerCase()

const isBlank = (cell) => String(cell ?? '').trim() === ''

// `actual` is the tab's first row; `expected` the headers Bizlog writes;
// `required` how many of them every version has always had — a row shorter than
// that isn't an older Bizlog's but something else; `settled` how many the
// release before this one wrote. From there on the columns are ones no earlier
// Bizlog ever wrote, so whatever sits in those cells can only be the person's
// own, and is made room for rather than treated as a Bizlog column that moved.
// (When a release adds columns, set `settled` to the previous header count.)
export function checkHeaders(
  actual,
  expected,
  required = expected.length,
  settled = expected.length,
) {
  const wrong = []
  expected.forEach((name, column) => {
    if (!same(actual[column], name)) wrong.push({ column, expected: name, found: actual[column] })
  })
  if (wrong.length === 0) return { status: 'ok' }

  const firstWrong = wrong[0].column
  const add = expected.slice(firstWrong)
  if (firstWrong >= required) {
    if (add.every((_, i) => isBlank(actual[firstWrong + i]))) {
      return { status: 'upgrade', from: firstWrong, add, insert: false }
    }
    if (firstWrong >= settled) return { status: 'upgrade', from: firstWrong, add, insert: true }
  }
  return {
    status: 'mismatch',
    problems: wrong.map((w) => ({ ...w, found: String(w.found ?? '') })),
  }
}

// A1 column letter for a 0-based index: 0 -> A, 26 -> AA.
function letter(index) {
  let s = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  }
  return s
}

//
// Thrown when a tab's columns aren't where Bizlog needs them. The message is
// what the person reads, wherever the failure shows up (an entry's page, the
// Ledger, the activity log), so it says what's wrong and how to put it right.
//
export class SheetColumnsError extends Error {
  constructor(tab, problems) {
    const first = problems[0]
    const where = `column ${letter(first.column)}`
    const found = first.found === '' ? 'is empty' : `says "${first.found}"`
    const more = problems.length > 1 ? ` (and ${problems.length - 1} more differ)` : ''
    super(
      `The ${tab} tab's columns don't match what Bizlog expects: ${where} ${found} but should be "${first.expected}"${more}. ` +
        'To keep your records from landing in the wrong column, nothing is being written to or read from it. ' +
        'Put the header row back as it was (undo in the Sheet if you moved a column) and try again.',
    )
    this.name = 'SheetColumnsError'
    this.tab = tab
    this.problems = problems
  }
}
