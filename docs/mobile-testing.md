# Testing Bizlog on a real phone while you iterate

This guide is for working on Bizlog's code. If you just want to use Bizlog on your phone, see [Put Bizlog on your phone](../README.md#put-bizlog-on-your-phone) instead.

A desktop browser's device emulation gets layout roughly right and almost everything else wrong. The parts of Bizlog that matter most on a phone — the camera, the numeric keypad, safe-area insets under the gesture bar, the install flow, offline behavior, the Google sign-in popup — only behave truthfully on real hardware. This guide covers how to run the code you're editing on a phone with a fast feedback loop.

- [Two constraints that decide everything](#two-constraints-that-decide-everything)
- [Pick a setup](#pick-a-setup)
- [Android over USB (recommended)](#android-over-usb-recommended)
- [Same Wi-Fi, any phone — layout only](#same-wi-fi-any-phone--layout-only)
- [HTTPS tunnel — any phone, full features](#https-tunnel--any-phone-full-features)
- [iPhone notes](#iphone-notes)
- [Debugging on the device](#debugging-on-the-device)
- [What to check on a real device](#what-to-check-on-a-real-device)
- [Troubleshooting](#troubleshooting)

---

## Two constraints that decide everything

**1. Google sign-in only accepts `https://` origins and `localhost`.** Google's rules for an OAuth client's Authorized JavaScript origins are that the scheme must be HTTPS (localhost is exempt) and the host cannot be a raw IP address (localhost is exempt). So `http://192.168.1.20:5173` — what you'd naturally type to reach your computer from a phone on the same Wi-Fi — can never be registered, and sign-in from that address cannot work. A phone can complete sign-in only when the page is addressed as `localhost` (which the USB setup below arranges) or by a real HTTPS hostname (the tunnel setup).

**2. The PWA parts only exist in a production build.** `pnpm dev` serves source through Vite's dev server and does not generate the service worker or install manifest — `vite-plugin-pwa` does that at build time. Hot reload and the PWA are therefore two different loops, on two different ports (and so two different origins, which conveniently means a service worker from one can never interfere with the other):

| Loop              | Command                               | Port | Gets you                                      | Doesn't have                        |
| ----------------- | ------------------------------------- | ---- | --------------------------------------------- | ----------------------------------- |
| **Fast**          | `pnpm dev:usb` (or `dev:lan`)         | 5173 | Hot reload on every save                      | Service worker, install, offline    |
| **PWA / offline** | `pnpm preview:usb` (or `preview:lan`) | 4173 | The real build: install prompt, offline shell | Hot reload — rebuild to see changes |

Both serve under the `/bizlog/` base path, so the URL is always `…/bizlog/`, not just the host and port.

## Pick a setup

|                                    | Android + USB | Same Wi-Fi | HTTPS tunnel |
| ---------------------------------- | :-----------: | :--------: | :----------: |
| Works with                         |    Android    | Any phone  |  Any phone   |
| Needs a cable                      |      Yes      |     No     |      No      |
| Hot reload                         |      Yes      |    Yes     |   Usually¹   |
| Google sign-in, sync, Ledger       |    **Yes**    |     No     |     Yes²     |
| Install, service worker, offline   |    **Yes**    |     No     |     Yes²     |
| Camera, keypad, layout, safe areas |      Yes      |    Yes     |     Yes      |
| Setup effort                       |      Low      |   Lowest   |   Highest    |

¹ Through some tunnels the hot-reload websocket needs extra configuration; a manual reload always works. ² Requires a stable hostname registered as an OAuth origin — see [HTTPS tunnel](#https-tunnel--any-phone-full-features).

On Android, use USB. It's the only setup that gets the complete app working with no hosting, no public URL, and no Google Cloud changes beyond one extra origin.

---

## Android over USB (recommended)

`adb reverse` makes `localhost:<port>` _on the phone_ reach `localhost:<port>` _on your computer_, tunneled over the cable. To the phone's browser the app is served from `localhost` — which is both a secure context (so the service worker and install work over plain HTTP) and an origin Google accepts.

### One-time setup

1. **Enable developer mode on the phone.** Settings → About phone → (on Samsung: Software information →) tap **Build number** seven times.
2. **Enable USB debugging.** Settings → Developer options → **USB debugging**.
3. **Install `adb`** (Android SDK Platform-Tools): `brew install android-platform-tools` on macOS, `winget install Google.PlatformTools` on Windows, or your distribution's `adb` / `android-tools` package on Linux.
4. **Plug in the phone** (use a data cable — some charge-only cables work for power but not for `adb`) and accept the _Allow USB debugging?_ prompt on the phone.
5. Confirm it's visible:
   ```bash
   adb devices
   ```
   Your phone should be listed as `device`. `unauthorized` means the prompt on the phone hasn't been accepted; an empty list usually means the cable, or debugging not enabled.
6. **Register both local origins** in your OAuth client (Google Cloud Console → Google Auth Platform → Clients → your client → Authorized JavaScript origins), if you haven't already:
   ```
   http://localhost:5173
   http://localhost:4173
   ```
   An origin is scheme + host + port, so `http://localhost` alone does not cover either of these, and each port needs its own entry.
7. **Forward the ports.** This is per-connection: re-run it whenever you unplug the phone or restart `adb`.
   ```bash
   adb reverse tcp:5173 tcp:5173
   adb reverse tcp:4173 tcp:4173
   ```
   With more than one device attached, add `-s <serial>` (from `adb devices`).

### The fast loop — UI, forms, sign-in, sync, Ledger

```bash
pnpm dev:usb
```

Then, in Chrome **on the phone**, open `http://localhost:5173/bizlog/`. Edit code on your computer; the phone updates on save.

`dev:usb` is `vite --host 127.0.0.1 --strictPort`: it listens on the loopback interface only (nothing is exposed to your network) and fails loudly rather than silently moving to another port, since the port you forwarded is the one that has to be used. Pinning IPv4 loopback is a precaution — on machines where `localhost` resolves to the IPv6 address first, a plain `vite` can end up listening on IPv6 only, which a forwarded connection won't reach.

### The PWA loop — install, offline, service worker

```bash
pnpm preview:usb
```

(a `vite build` followed by `vite preview` on `127.0.0.1:4173`), then open `http://localhost:4173/bizlog/` on the phone. Chrome's menu will offer **Install app** — that installs the build you just made, launching as a standalone app with the real icon and theme color.

To avoid restarting for every change, split it across two terminals — `vite build --watch` regenerates `dist/` (including a fresh service worker) on every save, and `vite preview` just serves whatever is on disk:

```bash
pnpm build --watch                                     # terminal 1
pnpm preview --host 127.0.0.1 --strictPort             # terminal 2
```

After a rebuild, reload the page on the phone. The service worker uses `registerType: 'prompt'`: the new version is downloaded in the background but isn't swapped in under you, so the page keeps running the old build until you tap **Update now** on the "A new version of Bizlog is ready" banner (the app also looks for a new version every hour). If the banner doesn't appear after a reload, or you still see the old build after tapping it, unregister the worker (see [Troubleshooting](#troubleshooting)).

### Testing offline with the cable still plugged in

The tunnel rides on the USB cable, not the phone's radios, so turning on **airplane mode** should cut off Google while leaving your dev server reachable. That's exactly the condition the offline queue exists for: log an entry, watch the "waiting to sync" notice appear on the home screen, switch airplane mode off, and watch it sync. With the preview build installed, the service worker will additionally serve the app shell with the computer disconnected entirely.

---

## Same Wi-Fi, any phone — layout only

Useful for a quick look at how a change lays out on a real screen, without a cable.

```bash
pnpm dev:lan
```

Find your computer's LAN address (`ipconfig getifaddr en0` on macOS, `hostname -I` on Linux, `ipconfig` on Windows), and open `http://<that address>:5173/bizlog/` on the phone. Your OS firewall may ask whether to allow incoming connections.

What this can and can't do, given the [two constraints](#two-constraints-that-decide-everything):

- **Can:** hot reload, real-device layout, the camera and gallery pickers, the numeric keypad, and logging entries — they queue locally exactly as they would offline.
- **Can't:** sign in (so no sync and no Ledger — queued entries just sit as pending), and no service worker or install. This is a limitation of Google's rules, not something to configure around.

`dev:lan` listens on every network interface, so anyone on the same network can load the dev server while it's running. Use it on a network you trust.

---

## HTTPS tunnel — any phone, full features

A tunnel (Cloudflare Tunnel, ngrok, and similar) gives the dev server a public `https://` hostname, which satisfies both constraints at once. It's the way to get full-featured testing on an iPhone, and the way to test on any phone without a cable.

Two things make this the highest-effort option:

- **The hostname must be stable, and registered.** Google needs the exact origin in your OAuth client's Authorized JavaScript origins. A tunnel that hands out a new random hostname on every run means editing Google Cloud Console on every run; use a provider's reserved or static domain instead.
- **Vite rejects unfamiliar hostnames.** Both the dev and preview servers answer only to `localhost` and IP addresses by default, returning a 403 for any other `Host` header (a defense against DNS-rebinding attacks). Opt your tunnel's hostname in via `.env`:
  ```bash
  BIZLOG_ALLOWED_HOSTS=my-tunnel.example.dev
  ```
  Comma-separated for several; a leading dot (`.example.dev`) matches subdomains too. This is read by `vite.config.js` for both servers and is empty — Vite's default — when unset.

Then run the server normally (`pnpm dev` or `pnpm preview`), point the tunnel at the port, register `https://my-tunnel.example.dev` as an origin, and open it on the phone. If hot reload doesn't connect through your tunnel, you may need `server.hmr.clientPort` set to 443; a manual reload works regardless.

The tunnel exposes your dev server to the internet for as long as it's running. Stop it when you're done.

---

## iPhone notes

There's no `adb reverse` equivalent, so USB-only testing isn't available. Use the [HTTPS tunnel](#https-tunnel--any-phone-full-features) for full-featured testing, [same Wi-Fi](#same-wi-fi-any-phone--layout-only) for quick layout checks, or deploy to GitHub Pages and test the real URL.

- **Debugging:** enable Settings → Safari → Advanced → Web Inspector on the phone (the exact path shifts between iOS versions), connect it to a Mac by cable, and use Safari's **Develop** menu on the Mac.
- **Install:** Share → **Add to Home Screen**.
- **Separate storage:** a home-screen web app on iOS keeps its own storage, separate from the same site in a Safari tab. Expect the installed app to start signed out and without your business list; sign in there and the list comes back from the copy kept in your Drive (see the README's [Backup and multiple devices](../README.md#backup-and-multiple-devices)). Anything still waiting to send in the Safari tab stays in that tab's storage, so let it finish syncing before you switch.

---

## Debugging on the device

On the Android setup, desktop Chrome (or Edge: `edge://inspect`) is a full DevTools for the phone. Open `chrome://inspect/#devices`, find the phone's tab (or the installed app, while it's running), and click **inspect**.

Worth knowing for this app specifically, under the **Application** panel:

- **IndexedDB → `bizlog-db` → `log`** is the offline queue: one record per entry, keyed `entry:<id>`, with a `status` of `pending`, `syncing`, `synced`, or `error`, plus the failure message and attempt count. This is the first place to look when an entry misbehaves. Edits and deletes waiting to be sent for entries already in the Sheet are in `bizlog-edits`, and half-typed forms in `bizlog-drafts`.
- **Local storage** holds `bizlog.businesses` (the business list) and `bizlog.activeBusinessId`.
- **Service Workers** shows the registered worker (preview build only) and lets you unregister it.

The **Network** panel shows every call to Google's APIs with the real response body, which is the fastest way to diagnose a sync or Ledger failure.

---

## What to check on a real device

Most of these can't be verified in an emulator at all.

- **Numeric keypad.** Tapping Amount or Miles should bring up a keypad with a decimal point, and letters or a second `.` should be ignored. Edit the middle of a number and confirm the caret doesn't jump to the end.
- **Camera and gallery.** On a form's attachment tray, **Camera** should open the camera directly and **Photos** should open the gallery, with **Browse files** for anything else (that's why camera and gallery are separate controls: a single input with `capture` skips the picker on most Android browsers, leaving no way to attach a screenshot). Afterward, check the uploaded file in Drive — it should be a few hundred KB rather than the multi-megabyte camera original, named `<date> <vendor> [<id>].jpg`.
- **Layout at real widths.** Open both forms and the Ledger with the keyboard up and down. Nothing should scroll sideways, and the page shouldn't open zoomed in, even with a very long vendor name; a form's title and **Save** button should stay on screen, with Save above the keyboard (Android; iOS doesn't resize the page for its keyboard, so check that the field being typed in stays visible); the bottom action bar should clear the gesture bar or home indicator.
- **Cards.** On the home screen and in the Ledger, tap a card (it opens), its picture (the home screen opens the file) and Edit and Delete. Log something with only an amount and check the card says what's missing.
- **Info popovers.** Tap each **i** — including Rate, which sits in the right-hand column. Each popover should stay fully on-screen with its IRS link tappable.
- **The Install button.** In Chrome on Android, **Install Bizlog** should appear on the home screen and as a card in Configuration, open the system's install dialog from a tap, and be gone once installed (and from a launch out of the icon). In Brave, Samsung Internet, Firefox and Safari, note whether the button appears, and that Configuration's steps for the device are right.
- **Catch up.** Pick several photos from the gallery (they should be listed in a moment, with a message about anything left out). Open one: the receipt should be at the top and readable, and tapping it should open it full screen. Finish it with **Save and next**, pass one with **Not now**, then type into a card, switch to another app for a while (or swipe Bizlog away) and reopen it: the list and what you typed should still be there. Import a real CSV from your bank and check the guessed sign and columns against the file; match a line with its receipt from each side, separate them once, and save a receipt whose amount is on the list to see it ask. Do the same import with a mileage log from your own app or spreadsheet, and try **Repeat a trip** (a weekly route over a month) and untick a date. With the keyboard up, **Save** and **Not now** should stay in reach, as should the button under a long list of lines.
- **Install.** The installed app should open standalone (no browser bar) with the correct icon and theme color, and the maskable icon shouldn't be clipped awkwardly by your launcher's icon shape.
- **Sign-in inside the installed app.** The Google popup should open and return correctly from standalone mode, not only from a browser tab.
- **Offline queue.** Airplane mode on → log an entry → the "waiting to sync" notice appears → airplane mode off → it syncs and the notice clears.
- **Ledger end to end.** Open an entry, change it, save, and confirm the change in the actual Sheet; then delete a throwaway entry.
- **Dark mode.** Flip the system theme; every screen should stay legible.

---

## Troubleshooting

| Symptom                                         | Likely cause and fix                                                                                                                                                                                                                                                                          |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adb devices` is empty                          | Data-capable cable? USB debugging on? Try another port or cable. On the phone, set the USB mode to File transfer if it's on charge-only.                                                                                                                                                      |
| `adb devices` shows `unauthorized`              | Accept the _Allow USB debugging?_ prompt on the phone. If it never appears: Developer options → **Revoke USB debugging authorizations**, then replug.                                                                                                                                         |
| `ERR_CONNECTION_REFUSED` in the phone's browser | In order: is the dev/preview server actually running; is the port in the URL the one you forwarded; did you re-run `adb reverse` after replugging (`adb reverse --list` shows active rules); and use the `:usb` scripts, which pin the server to `127.0.0.1`.                                 |
| Blank page or 404                               | The URL is missing the `/bizlog/` base path.                                                                                                                                                                                                                                                  |
| Sign-in fails with `origin_mismatch`            | The exact origin isn't registered. Scheme, host, **and port** must match: add both `http://localhost:5173` and `http://localhost:4173`. Changes in the console can take a few minutes to apply.                                                                                               |
| Sign-in never opens, or "access blocked"        | Your Google account isn't in the OAuth client's **Test users** list, or the page is on a LAN IP address, which Google can't accept — switch to the USB or tunnel setup.                                                                                                                       |
| Tunnel URL returns 403                          | The hostname isn't in `BIZLOG_ALLOWED_HOSTS`. Restart the server after editing `.env`.                                                                                                                                                                                                        |
| Old UI after a rebuild (preview build)          | Reload and then tap **Update now** on the banner. If it never appears, unregister the worker: remote DevTools → Application → Service Workers → **Unregister**. Prefer this over **Clear site data**, which also deletes the offline queue (unsent entries) and the on-device receipt copies. |
| Install option never appears                    | The install prompt only exists in the preview build, never under `pnpm dev`. Also confirm the page is served from `localhost` or HTTPS.                                                                                                                                                       |
| Changes don't appear in the fast loop           | You're on the preview port (4173) rather than the dev port (5173), or the service worker from an earlier preview run is controlling the page — they're separate origins, so check the port in the address bar.                                                                                |
