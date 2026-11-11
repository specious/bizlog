import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTES, hrefOf, routeOf, titleOf, urlOf, visibleRoute } from '../src/lib/routes.js'

test('every screen reads back from its own link', () => {
  for (const r of ROUTES) assert.equal(routeOf(hrefOf(r)), r)
})

test('an empty, unknown or odd hash is the home screen', () => {
  for (const hash of [
    '',
    '#',
    '#/',
    undefined,
    null,
    '#/nope',
    '#ledger',
    '#/ledger/extra',
    '#/LEDGER',
  ]) {
    assert.equal(routeOf(hash), 'home', String(hash))
  }
})

test('a trailing slash does not matter', () => {
  assert.equal(routeOf('#/ledger/'), 'ledger')
  assert.equal(routeOf('#/configuration//'), 'configuration')
})

test('urls keep the path and query and carry the route in the hash', () => {
  const at = { pathname: '/bizlog/', search: '?x=1' }
  assert.equal(urlOf('summary', at), '/bizlog/?x=1#/summary')
  assert.equal(urlOf('home', at), '/bizlog/?x=1')
})

test('every screen has a title', () => {
  for (const r of ROUTES) assert.ok(titleOf(r).includes('Bizlog'))
})

test('ledger and summary need a business; the rest stand as they are', () => {
  assert.equal(visibleRoute('ledger', 0), 'configuration')
  assert.equal(visibleRoute('summary', 0), 'configuration')
  assert.equal(visibleRoute('home', 0), 'home')
  assert.equal(visibleRoute('configuration', 0), 'configuration')
  assert.equal(visibleRoute('ledger', 1), 'ledger')
  assert.equal(visibleRoute('summary', 2), 'summary')
})
