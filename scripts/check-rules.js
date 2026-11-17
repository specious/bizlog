import process from 'node:process'
import { RULES, staleRules } from '../src/lib/rules.js'

//
// Lists the IRS thresholds in src/lib/rules.js that haven't been re-verified
// within a year, as the body of a GitHub issue (see .github/workflows/rules-
// review.yml). Exits 0 and prints nothing when every rule is current; exits 1
// with the list when some aren't.
//
//   node scripts/check-rules.js [maxAgeDays]
//
const maxAgeDays = Number(process.argv[2]) || 365
const stale = staleRules(new Date(), maxAgeDays)
if (stale.length === 0) process.exit(0)

const rows = stale.map(
  (r) =>
    `- **${r.what}** (\`${r.key}\`) — last verified ${r.verifiedOn}, ${r.ageDays} days ago. Source: ${r.source}`,
)
console.log(
  [
    `${stale.length} of the ${Object.keys(RULES).length} IRS figures in \`src/lib/rules.js\` haven't been checked in over ${maxAgeDays} days.`,
    '',
    'The IRS reissues its publications and adjusts figures for inflation every year. For each one below: open the source, confirm or correct the value in `src/lib/rules.js`, set `verifiedOn` to the day you checked, and note anything that changed in `docs/irs-rules.md`.',
    '',
    ...rows,
    '',
    'Also worth a look each year: the standard mileage rates (checked weekly by another workflow), and any year-by-year tables in `src/lib/rules.js`.',
  ].join('\n'),
)
process.exit(1)
