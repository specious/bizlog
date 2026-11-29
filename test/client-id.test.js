import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CLIENT_ID_SUFFIX, checkClientId, describeClientIdProblem } from '../src/lib/client-id.js'

const GOOD = '123456789012-testclientid.apps.googleusercontent.com'

test('a client ID as Google issues it is accepted as it is', () => {
  const check = checkClientId(GOOD)
  assert.deepEqual(check, { ok: true, id: GOOD, problem: null, why: null })
  assert.equal(describeClientIdProblem(check), null)
})

test('the stray whitespace a pasted secret picks up is harmless and removed', () => {
  assert.equal(checkClientId(`${GOOD}\n`).id, GOOD)
  assert.equal(checkClientId(`  ${GOOD}  `).id, GOOD)
  assert.equal(checkClientId(`\r\n${GOOD}\r\n`).ok, true)
})

test('nothing, or only whitespace, is "missing"', () => {
  for (const raw of [undefined, null, '', '   ', '\n', 42, {}]) {
    const check = checkClientId(raw)
    assert.equal(check.ok, false, String(raw))
    assert.equal(check.id, null)
    assert.equal(check.problem, 'missing')
  }
})

test('what people paste instead of the ID is turned away, and named', () => {
  const cases = [
    [`VITE_GOOGLE_CLIENT_ID=${GOOD}`, /setting name/],
    [`VITE_GOOGLE_CLIENT_ID = ${GOOD}`, /setting name/],
    [`"${GOOD}"`, /quotation marks/],
    [`'${GOOD}'`, /quotation marks/],
    [`${GOOD} ${GOOD}`, /space or line break/],
    [`123456789012-abc\n.apps.googleusercontent.com`, /space or line break/],
    ['GOCSPX-abcdef', /client secret/],
    ['AIzaSyA12345abcdef', /API key/],
    ['your-client-id.apps.googleusercontent.com', /placeholder/],
    ['YOUR_CLIENT_ID.apps.googleusercontent.com', /placeholder/],
    ['123456789012', /doesn't end in/],
    ['my-project-id', /doesn't end in/],
    ['123456789012-abcdef.apps.googleusercontent.org', /doesn't end in/],
    [CLIENT_ID_SUFFIX, /characters a client ID never has/],
    ['12345/6789-abcdef.apps.googleusercontent.com', /characters a client ID never has/],
    ['https://123456789012-abcdef.apps.googleusercontent.com', /characters a client ID never has/],
  ]
  for (const [raw, expected] of cases) {
    const check = checkClientId(raw)
    assert.equal(check.ok, false, raw)
    assert.equal(check.id, null, raw)
    assert.equal(check.problem, 'malformed', raw)
    assert.match(check.why, expected, raw)
  }
})

test('the placeholder in .env.example is never mistaken for a real ID', () => {
  // The value someone gets by copying the file and forgetting to edit it.
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8')
  const value = example.match(/^VITE_GOOGLE_CLIENT_ID=(.*)$/m)?.[1]
  assert.ok(value, 'found the setting in .env.example')
  const check = checkClientId(value)
  assert.equal(check.ok, false)
  assert.match(check.why, /placeholder/)
})

test('a problem is described the same way wherever it is shown', () => {
  const missing = describeClientIdProblem(checkClientId(undefined))
  assert.match(missing.title, /isn't set up/)
  assert.match(missing.detail, /no Google client ID/)
  const wrong = describeClientIdProblem(checkClientId('GOCSPX-abc'))
  assert.match(wrong.title, /looks wrong/)
  assert.match(wrong.detail, /^The client ID in this build is a client secret/)
  for (const p of [missing, wrong]) {
    assert.match(p.detail, /sign-in can't work/)
    // Always says what to do and where to put it.
    assert.match(p.fix, /VITE_GOOGLE_CLIENT_ID/)
    assert.match(p.fix, /secret/)
    assert.match(p.fix, /\.env/)
  }
})
