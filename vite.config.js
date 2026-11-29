import { defineConfig, loadEnv } from 'vite'
import solid from 'vite-plugin-solid'
import { VitePWA } from 'vite-plugin-pwa'
import { gitBuildId } from './scripts/build-id.js'

//
// The path the app is served under. The default, '/bizlog/', is right for
// https://<user>.github.io/bizlog/. Anywhere else, set BIZLOG_BASE (in .env
// for local runs; a repository variable for the deploy workflow) instead of
// editing this file, so pulling updates never conflicts with your change:
//
//   https://<user>.github.io/<repo>/        BIZLOG_BASE=/<repo>/
//   https://<user>.github.io/ (user/org
//   page) or a custom domain                BIZLOG_BASE=/
//
// A wrong value shows as a blank page after deploying, so a value that isn't
// a plain path is an error here rather than a quiet guess. The slashes at
// either end are optional ('repo', '/repo' and '/repo/' all mean '/repo/').
//
const DEFAULT_BASE = '/bizlog/'

const resolveBase = (value) => {
  const raw = (value || '').trim()
  if (!raw) return DEFAULT_BASE
  const segments = raw.split('/').filter(Boolean)
  if (segments.some((segment) => !/^[\w~-]+(\.[\w~-]+)*$/.test(segment))) {
    throw new Error(
      `BIZLOG_BASE is "${raw}", which isn't a path like "/repo/" or "/". ` +
        'Give only the part of the address after the host, with no ' +
        'https://, query, "." or ".." segments.',
    )
  }
  return segments.length ? `/${segments.join('/')}/` : '/'
}

//
// Content Security Policy for the built app. The sign-in token sits in the
// browser's storage and every request goes straight to Google, so the page is
// restricted to running its own scripts and talking to Google's API hosts:
// markup injected by a bug elsewhere can neither run nor send anything out.
// GitHub Pages can't set response headers, so it's a <meta> tag, added to the
// build only — the dev server's hot reload needs inline scripts.
//
//   script-src   the app, Google Identity Services (sign-in) and the Drive
//                Picker's loader; 'wasm-unsafe-eval' is for PDF.js's image
//                decoders (WebAssembly only, not eval)
//   connect-src  Sheets, Drive and the account lookup; blob: for files held
//                in memory
//   frame-src    the Google sign-in and Drive Picker frames
//   style-src    'unsafe-inline' because components set style attributes
//
// Verify after changing anything it covers: sign in, attach from Drive, open
// a PDF, install the app (see the README's Deploying section).
//
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://*.gstatic.com https://*.google.com",
  "connect-src 'self' blob: https://accounts.google.com/gsi/ https://oauth2.googleapis.com https://sheets.googleapis.com https://www.googleapis.com https://content.googleapis.com",
  'frame-src https://accounts.google.com/gsi/ https://docs.google.com https://content.googleapis.com',
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const contentSecurityPolicy = () => ({
  name: 'bizlog-content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
      injectTo: 'head-prepend',
    },
  ],
})

export default defineConfig(({ mode }) => {
  //
  // Vite's dev and preview servers answer only to localhost and raw IPs
  // by default and return 403 for any other Host header — a deliberate
  // defense against DNS-rebinding, but it also blocks reaching the
  // server through a tunnel hostname (ngrok, Cloudflare Tunnel, ...).
  // Setting BIZLOG_ALLOWED_HOSTS (comma-separated; a leading dot
  // matches subdomains too, e.g. ".ngrok-free.app") opts specific
  // hostnames in. Unset, this is an empty list, i.e. Vite's default.
  //
  const env = loadEnv(mode, '.', '')
  const BASE = resolveBase(env.BIZLOG_BASE)
  const allowedHosts = (env.BIZLOG_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    base: BASE,
    // Which build this is, for Settings and the reports people copy (see
    // scripts/build-id.js). Read once, when the build or dev server starts.
    define: { __APP_BUILD__: JSON.stringify(gitBuildId()) },
    server: { allowedHosts },
    preview: { allowedHosts },
    build: {
      rolldownOptions: {
        output: {
          //
          // Solid goes in a file of its own. The app's code changes with
          // nearly every release; the framework almost never does, and its
          // file name (a hash of its contents) stays the same when it
          // doesn't — so an installed copy that updates fetches only the
          // files that changed, not Solid again each time. (The PDF
          // libraries, loaded on demand, and each screen opened through
          // lazyScreen already get their own files.)
          //
          codeSplitting: {
            groups: [{ name: 'solid', test: /node_modules[\\/]solid-js[\\/]/ }],
          },
        },
      },
    },
    plugins: [
      solid(),
      contentSecurityPolicy(),
      VitePWA({
        // A new version waits until the person takes it (see UpdateBanner in
        // the app) instead of reloading the page under them mid-entry.
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'icons/*.png'],
        manifest: {
          id: BASE,
          name: 'Bizlog',
          short_name: 'Bizlog',
          description:
            'Log your business as it happens — cash purchases, mileage, expenses and income — and keep the time-stamped record the IRS looks for, in your own Google Sheet. Use all of it or just what you need.',
          // Light, to match the app. (Splash and status bar are static in a
          // manifest; the meta tags in index.html handle dark mode at runtime.)
          theme_color: '#ffffff',
          background_color: '#f4f6f9',
          display: 'standalone',
          orientation: 'portrait',
          start_url: BASE,
          scope: BASE,
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'icons/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // App shell + static assets only — every network call this app
          // makes goes straight to Google's own domains, never back to
          // same-origin, so there's no API route here to special-case.
          // .mjs is the PDF.js worker (see src/lib/pdf.js): precached so a
          // PDF staged with no signal still gets its thumbnail and viewer.
          globPatterns: ['**/*.{js,mjs,css,html,svg,png}'],
        },
      }),
    ],
  }
})
