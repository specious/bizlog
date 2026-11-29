import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { titleOf } from '../src/lib/routes.js'

//
// What the app calls itself appears in several places that nothing connects:
// the page's <title> and description, the home screen's title once the app
// has loaded, the install manifest, and package.json. They drifted apart once
// (the tab said one thing before the app loaded and another after), so this
// pins them to each other.
//
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const html = read('index.html')
const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]
const metaDescription = /name="description"\s+content="([^"]*)"/.exec(html)?.[1]
const manifestDescription = /description:\s*\n?\s*'([^']*)'/.exec(read('vite.config.js'))?.[1]
const packageDescription = JSON.parse(read('package.json')).description

test('the page is titled the same before and after the app loads', () => {
  assert.ok(title, 'index.html has a <title>')
  assert.equal(titleOf('home'), title)
})

test('the title starts with the name and a capital after the dash', () => {
  assert.match(title, /^Bizlog — [A-Z]/)
})

test('the page, the install manifest and package.json describe the app in the same words', () => {
  assert.ok(metaDescription, 'index.html has a description')
  assert.equal(manifestDescription, metaDescription)
  assert.equal(packageDescription, metaDescription)
})

test('nothing calls the app tax compliant', () => {
  for (const text of [title, titleOf('home'), metaDescription, manifestDescription]) {
    assert.doesNotMatch(text, /compliant|compliance/i)
  }
})
