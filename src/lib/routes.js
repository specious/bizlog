//
// Where each screen lives in the address bar. The route is the URL's hash
// (https://…/bizlog/#/ledger), not a path: the app is a static site on GitHub
// Pages, which has nothing to answer /bizlog/ledger with — a reload or a
// bookmark of a real path would be a 404 — and a hash needs no server at
// all, so it also works from the installed app with no signal.
//
// Pure, so it's tested; the part that talks to the browser is router.js.
//

export const ROUTES = ['home', 'ledger', 'summary', 'catchup', 'configuration']

const PATHS = {
  home: '/',
  ledger: '/ledger',
  summary: '/summary',
  catchup: '/catch-up',
  configuration: '/configuration',
}
const TITLES = {
  home: 'Bizlog — Log your business as it happens',
  ledger: 'Ledger · Bizlog',
  summary: 'Year summary · Bizlog',
  catchup: 'Catch up · Bizlog',
  configuration: 'Configuration · Bizlog',
}

// The screen a location hash names. Anything it doesn't recognise — an old
// bookmark, a typo, a hash some other script added — is the home screen.
export function routeOf(hash) {
  const path = String(hash ?? '')
    .replace(/^#/, '')
    .replace(/\/+$/, '')
  return ROUTES.find((r) => r !== 'home' && PATHS[r] === path) ?? 'home'
}

// For an <a href>. Home is "#/" rather than "#" so the link stays a route.
export const hrefOf = (route) => `#${PATHS[route] ?? PATHS.home}`

// For history.pushState: home is the bare address, with no hash left in it.
export function urlOf(route, { pathname, search }) {
  return route === 'home' ? `${pathname}${search}` : `${pathname}${search}${hrefOf(route)}`
}

export const titleOf = (route) => TITLES[route] ?? TITLES.home

// Ledger, Summary and Catch up are about a business; without one the only place
// worth being is Configuration, where one is added.
export function visibleRoute(route, businessCount) {
  return businessCount === 0 && ['ledger', 'summary', 'catchup'].includes(route)
    ? 'configuration'
    : route
}
