//
// Which build of Bizlog this is, as worked out when it was built (see
// scripts/build-id.js for what the label means). Where nothing has filled it in
// — the unit tests run these files as they are — it says so rather than guess.
//
export const BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : '0.0.0-dev'
