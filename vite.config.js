import { defineConfig, loadEnv } from 'vite'
import solid from 'vite-plugin-solid'
import { VitePWA } from 'vite-plugin-pwa'

//
// If you're deploying to https://<user>.github.io/<repo>/, set base to
// '/<repo>/'. If this is a user/org page (https://<user>.github.io/) or
// you're using a custom domain, set base to '/'.
//
const BASE = '/bizlog/'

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
  const allowedHosts = (env.BIZLOG_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    base: BASE,
    server: { allowedHosts },
    preview: { allowedHosts },
    plugins: [
      solid(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icons/*.png'],
        manifest: {
          id: BASE,
          name: 'Bizlog',
          short_name: 'Bizlog',
          description: 'Log business expenses and mileage in seconds.',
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
