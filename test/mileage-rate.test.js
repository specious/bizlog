import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mileageRateFor, mileageRateStatus } from '../src/lib/mileage-rate.js'
import {
  parseIrsMileageRates,
  periodStart,
  renderRateTable,
  replaceRateTable,
} from '../scripts/irs-mileage.js'

test('the IRS rate changes on the exact effective dates, including the 2026 mid-year change', () => {
  assert.equal(mileageRateFor('2025-12-31'), 0.7)
  assert.equal(mileageRateFor('2026-01-01'), 0.725)
  assert.equal(mileageRateFor('2026-06-30'), 0.725)
  assert.equal(mileageRateFor('2026-07-01'), 0.76)
  assert.equal(mileageRateFor('2022-06-30'), 0.585)
  assert.equal(mileageRateFor('2022-07-01'), 0.625)
})

test('dates beyond the table keep the latest known rate; dates before it use the oldest', () => {
  assert.equal(mileageRateFor('2031-03-03'), 0.76)
  assert.equal(mileageRateFor('2015-05-05'), 0.575)
})

test('a rate is known through the end of the last year the table covers, and no further', () => {
  assert.equal(mileageRateStatus('2026-12-31').known, true)
  assert.equal(mileageRateStatus('2025-03-01').known, true)
  // The IRS hasn't (as far as the table knows) published 2027's rate.
  const next = mileageRateStatus('2027-01-02')
  assert.equal(next.known, false)
  assert.equal(next.rate, 0.76)
  // Before the table starts, the fallback is a guess too.
  assert.equal(mileageRateStatus('2015-05-05').known, false)
})

test('period labels become the date their rate took effect', () => {
  assert.equal(periodStart('2026 (July 1 – Dec. 31)'), '2026-07-01')
  assert.equal(periodStart('2026 (Jan. 1 – June 30)'), '2026-01-01')
  assert.equal(periodStart('7/1/2022-12/31/2022'), '2022-07-01')
  assert.equal(periodStart('1/1/2022-6/30/2022'), '2022-01-01')
  assert.equal(periodStart('2025'), '2025-01-01')
  assert.equal(periodStart('2018 TCJA'), '2018-01-01')
  assert.equal(periodStart('Period'), null)
})

const PAGE = `<h2>Mileage rates for all years (cents/mile)</h2><table><thead><tr><th>Period</th>
<th>Business use</th></tr></thead><tbody>
<tr><td>2026 (July&nbsp;1 – Dec.&nbsp;31)</td><td>76</td><td>14</td><td>23.5</td><td><a href="/x">IR-2026-29</a></td></tr>
<tr><td>2026 (Jan.&nbsp;1 – June&nbsp;30)</td><td>72.5</td><td>14</td><td>20.5</td><td>IR</td></tr>
<tr><td>2025</td><td style="width:140px;">70</td><td>14</td><td>21</td><td>IR</td></tr>
<tr><td>7/1/2022-12/31/2022</td><td>62.5</td><td>14</td><td>22</td><td>IR</td></tr>
<tr><td>1/1/2022-6/30/2022</td><td>58.5</td><td>14</td><td>18</td><td>IR</td></tr>
<tr><td>2019</td><td>58</td><td>14</td><td>20</td><td>IR</td></tr>
</tbody></table><p>after</p>`

test('the IRS table is read oldest first, in dollars, from the cutoff year on', () => {
  assert.deepEqual(parseIrsMileageRates(PAGE), [
    { from: '2022-01-01', rate: 0.585 },
    { from: '2022-07-01', rate: 0.625 },
    { from: '2025-01-01', rate: 0.7 },
    { from: '2026-01-01', rate: 0.725 },
    { from: '2026-07-01', rate: 0.76 },
  ])
})

test('a page without the table, or with nonsense in it, is an error — never an empty update', () => {
  assert.throws(() => parseIrsMileageRates('<p>Page not found</p>'), /no "Mileage rates/)
  assert.throws(
    () => parseIrsMileageRates(PAGE.replace('<td>76</td>', '<td>760</td>')),
    /Implausible rate/,
  )
  assert.throws(
    () =>
      parseIrsMileageRates(
        '<h2>Mileage rates for all years</h2><table><tr><td>x</td></tr></table>',
      ),
    /no rows/,
  )
})

test('the table block is swapped in place and the markers are required', () => {
  const rows = [{ from: '2030-01-01', rate: 0.8 }]
  const source = `before\n${renderRateTable([{ from: '2020-01-01', rate: 0.5 }])}\nafter`
  const out = replaceRateTable(source, rows)
  assert.match(out, /^before\n/)
  assert.match(out, /\nafter$/)
  assert.match(out, /\{ from: '2030-01-01', rate: 0.8 \}/)
  assert.doesNotMatch(out, /2020-01-01/)
  assert.throws(() => replaceRateTable('no markers here', rows), /markers/)
})
