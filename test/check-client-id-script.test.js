import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { readFileSync } from 'node:fs'

//
// scripts/check-client-id.js is what turns a missing or wrong Google client ID
// into a red deploy with the fix in the message, in place of a green one that
// publishes a site nobody can sign in to. Run for real, as the workflow runs it.
//
const script = new URL('../scripts/check-client-id.js', import.meta.url).pathname
const GOOD = '123456789012-testclientid.apps.googleusercontent.com'

function run(value) {
  const env = { PATH: process.env.PATH }
  if (value !== undefined) env.VITE_GOOGLE_CLIENT_ID = value
  const result = spawnSync(process.execPath, [script], { env, encoding: 'utf8' })
  return { code: result.status, out: result.stdout + result.stderr }
}

test('a usable client ID passes', () => {
  const { code, out } = run(GOOD)
  assert.equal(code, 0)
  assert.doesNotMatch(out, /::error/)
})

test('a missing client ID fails, and says what to do and where', () => {
  for (const value of [undefined, '', '  \n']) {
    const { code, out } = run(value)
    assert.equal(code, 1, JSON.stringify(value))
    assert.match(out, /::error title=Sign-in isn't set up::/)
    assert.match(out, /repository secret VITE_GOOGLE_CLIENT_ID/)
    assert.match(out, /Run workflow/)
  }
})

test('a wrong one fails and says what is wrong with it, without printing it', () => {
  const secret = '123456789012-thisisnotprintedanywhere'
  const { code, out } = run(`"${secret}.apps.googleusercontent.com"`)
  assert.equal(code, 1)
  assert.match(out, /::error title=The Google client ID looks wrong::/)
  assert.match(out, /has quotation marks in it/)
  assert.doesNotMatch(out, /thisisnotprintedanywhere/)
})

test('the annotation is one line, so the run shows it whole', () => {
  const { out } = run(undefined)
  const annotation = out.split('\n').filter((line) => line.startsWith('::error'))
  assert.equal(annotation.length, 1)
  assert.match(annotation[0], /%0A1\. In your repository/)
})

test('the deploy workflow runs it first, with the secret, before installing or building anything', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8')
  const check = workflow.indexOf('node scripts/check-client-id.js')
  assert.ok(check > 0, 'the workflow runs the check')
  assert.ok(check < workflow.indexOf('pnpm install'), 'before dependencies are installed')
  assert.ok(check < workflow.indexOf('pnpm build'), 'before the site is built')
  const step = workflow.slice(check, workflow.indexOf('- run:', check + 1))
  assert.match(step, /VITE_GOOGLE_CLIENT_ID: \$\{\{ secrets\.VITE_GOOGLE_CLIENT_ID \}\}/)
})
