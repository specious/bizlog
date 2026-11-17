import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RULES, contractorThresholdCents, staleRules, usd } from '../src/lib/rules.js'

test('every rule says what it is, where it comes from, and when it was last verified', () => {
  for (const [key, rule] of Object.entries(RULES)) {
    assert.ok(rule.what.length > 10, `${key} has a description`)
    assert.ok(Number.isFinite(rule.value) && rule.value > 0, `${key} has a value`)
    assert.match(
      rule.source,
      /^https:\/\/(www\.irs\.gov|www\.law\.cornell\.edu)\//,
      `${key} cites the IRS or the regulation`,
    )
    assert.match(rule.verifiedOn, /^\d{4}-\d{2}-\d{2}$/, `${key} has a verified-on date`)
    assert.ok(!Number.isNaN(Date.parse(rule.verifiedOn)), `${key}'s date is a real date`)
  }
})

test('no rule claims to have been verified in the future', () => {
  const today = new Date().toISOString().slice(0, 10)
  for (const [key, rule] of Object.entries(RULES)) {
    assert.ok(rule.verifiedOn <= today, `${key} was verified on ${rule.verifiedOn}`)
  }
})

test('the 1099-NEC threshold follows the year the payments were made', () => {
  assert.equal(contractorThresholdCents(2026), 200000)
  assert.equal(contractorThresholdCents('2027'), 200000)
  assert.equal(contractorThresholdCents(2025), 60000)
  assert.equal(contractorThresholdCents(2020), 60000)
})

test('dollars are written without cents when whole', () => {
  assert.equal(usd(7500), '$75')
  assert.equal(usd(250000), '$2,500')
  assert.equal(usd(100050), '$1,000.50')
})

test('rules not re-verified within the year are listed, oldest first', () => {
  const rules = {
    fresh: { what: 'a', value: 1, source: 's', verifiedOn: '2026-10-01' },
    old: { what: 'b', value: 1, source: 's', verifiedOn: '2025-01-01' },
    older: { what: 'c', value: 1, source: 's', verifiedOn: '2024-06-01' },
  }
  const stale = staleRules(new Date('2026-11-17T00:00:00Z'), 365, rules)
  assert.deepEqual(
    stale.map((r) => r.key),
    ['older', 'old'],
  )
  assert.ok(stale[0].ageDays > stale[1].ageDays)
  assert.deepEqual(staleRules(new Date('2026-11-17T00:00:00Z'), 365, { fresh: rules.fresh }), [])
})

test('a rule with a date that cannot be read is treated as stale, not skipped', () => {
  const stale = staleRules(new Date('2026-11-17T00:00:00Z'), 365, {
    broken: { what: 'x', value: 1, source: 's', verifiedOn: 'someday' },
  })
  assert.equal(stale.length, 1)
})
