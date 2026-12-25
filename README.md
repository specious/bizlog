# Bizlog

### There's no receipt for a mile, and none for cash. Write it down when it happens.

**Bizlog is an app for your phone that logs a small business's expenses, mileage and income into a Google Sheet you own.** Tap, put down what you have, snap the receipt, done, with or without a signal. It's for US businesses, from a side gig to a shop: freelancers, contractors, shop owners, DoorDash and Uber drivers.

It's an open-source web app that you publish for yourself (free, on GitHub) and add to your home screen. Your entries go into a Google Sheet and Drive folder in your own account, which you can open, edit or export whenever you like. **No subscription, no backend, no company in the middle.**

![Storage: Google Sheets + Drive](https://img.shields.io/badge/storage-Google%20Sheets%20%2B%20Drive-1a8754)
![Backend: none](https://img.shields.io/badge/backend-none-lightgrey)
![PWA](https://img.shields.io/badge/installable-PWA-5A0FC8)
![License: ISC](https://img.shields.io/badge/license-ISC-3178c6)

## Who it's for

Any one of these is reason enough:

- **You just want an easy way to track what your business spends.** A few seconds per purchase, on the spot. No particular field has to be filled in: save a bare amount, or just a photo of the receipt, and finish it when you have a minute.
- **You're serious about tracking expenses the tax-compliant way**, and don't mind some setup once so that it's simple on the go afterwards. Entries are stamped when you save them, the forms ask for the business purpose and the rest of what the IRS wants to see, and the receipt stays with its entry. The regulations say a record made at the time "has a high degree of credibility not present with respect to a statement prepared subsequent thereto" ([more](#a-record-made-at-the-time)).
- **You want to learn the tax rules as you keep track.** The **ⓘ** beside a field says what the IRS asks and why, with a link to the source; the forms point out the traps as you reach them (a meal you eat alone near home doesn't count, and neither does commuting); and the year's summary shows the Schedule C line each category usually lands on.

## What it makes easy, once it's set up

**On the spot**

- Logging a purchase in seconds, one-handed, with no signal if need be.
- Recording **cash purchases**, which leave no paper trail at all unless you make one ([why that matters](#records-nobody-hands-you)).
- Logging **business miles** at the IRS rate for the day, with odometer readings if you like: note the first as you set off and the second when you arrive.
- Keeping each receipt with its entry: from the camera, your photos, or a file such as a PDF.
- Noting what you're paid, and which Form 1099 to expect for it.

**When you have a minute**

- Finishing what you saved in a hurry, and seeing what still lacks a vendor, a receipt or who a meal was with.
- [Catching up](#catching-up-on-older-entries) on a shoebox of receipts, a bank statement or a mileage log.
- Finding and fixing anything, in the app or straight in the Sheet.
- Not logging the same purchase twice: the app asks when one looks familiar.

**At tax time**

- Seeing the year by Schedule C category, as a [PDF report with every receipt](#year-summary-pdf-and-receipts) in ZIP files.
- [Giving your accountant access](#sharing-with-your-accountant) to a business's folder.
- Checking your [estimated tax payments](#estimated-tax-payments) against the due dates and what avoids a penalty.
- Working out [home office, depreciation and amortization](#assets-depreciation-and-home-office) worksheets.

And it does this for as many businesses as you run, each with its own Sheet and only the parts it needs, on every phone and computer you sign in on.

If that's you, the one-time setup is the only effort it asks for: about twenty minutes.

<p align="center">

[![Put Bizlog on your phone: about 20 minutes, once](https://img.shields.io/badge/Put_Bizlog_on_your_phone-about_20_minutes%2C_once-1a8754?style=for-the-badge)](#put-bizlog-on-your-phone)

</p>

> [!TIP]
> **Before you start**
>
> - **You'll need** a Google account, a free GitHub account, and about twenty minutes. It's all clicking in a browser: nothing to install, no terminal, no code to edit. Each step below says what to do and how long it takes.
> - **It's for US businesses.** The categories follow IRS Schedule C, the mileage rates are the IRS's, and amounts are US dollars.
> - **What it costs you** is a one-time setup in two web consoles, a sign-in tap about once a week until you get your Google app approved, and a Google "hasn't verified this app" screen, because you made the app. [Here's why that's the price of owning your data](#why-you-set-it-up-yourself).

**Find your way**

- **Getting it onto your phone:** [Put Bizlog on your phone](#put-bizlog-on-your-phone) · [Keeping your copy up to date](#keeping-your-copy-up-to-date)
- **Using it day to day:** [Logging entries](#logging-entries) · [Catching up on older entries](#catching-up-on-older-entries) · [The Ledger](#the-ledger--viewing-and-editing-what-youve-already-logged) · [Year summary, PDF and receipts](#year-summary-pdf-and-receipts)
- **How far the records can be trusted:** [A record made at the time](#a-record-made-at-the-time) · [What the IRS asks for](#what-the-irs-asks-for) · [Sheet schema](#sheet-schema)
- **Running or changing your own copy:** [Deploying your own copy](#deploying-your-own-copy) · [Development](#development) · [Customizing](#customizing)
- **Everything else:** the [Contents](#contents)

---

## Put Bizlog on your phone

The end result is an icon on your home screen that opens full-screen like any other app, and logs an expense or a trip in a few seconds, with or without a signal. There's no app store listing and no hosted copy, so you publish your own once: it's your fork of this repository, published by GitHub for free. After that, every phone, tablet or computer you use just opens its address.

**You'll need** a Google account, a free [GitHub account](https://github.com/signup) and about twenty minutes. Everything below happens in a browser.

1. **Fork this repository** (a minute). [**Fork it**](https://github.com/specious/bizlog/fork) into your GitHub account and **keep the name `bizlog`**, because the address your copy is published at is built from it ([a different name works too](#the-path-your-copy-is-served-from)). Your copy is now at `github.com/<your-github-username>/bizlog`.
2. **Create your Google sign-in** (about ten minutes, the longest step and the only one in Google's console). Follow [Google Cloud setup](#google-cloud-setup). When it asks for **Authorized JavaScript origins**, enter `https://<your-github-username>.github.io`, where your copy will live. You finish with a **Client ID**, a long string ending in `.apps.googleusercontent.com`. [Why you do this yourself](#why-you-set-it-up-yourself).
3. **Hand your copy the Client ID and switch on publishing** (three minutes), in your fork on GitHub:
   1. **Settings → Secrets and variables → Actions → New repository secret.** Name it `VITE_GOOGLE_CLIENT_ID` and paste the Client ID as its value.
   2. **Settings → Pages.** Set **Source** to **GitHub Actions**.
   3. **Actions** tab. GitHub switches workflows off in a new fork; click the green button to enable them.
4. **Publish** (one click, then a few minutes' wait). **Actions → Deploy to GitHub Pages → Run workflow.** When the run turns green, your copy is live at `https://<your-github-username>.github.io/bizlog/`.

   **A red run before you've finished step 3 is expected, and the fix is always the same: add the secret, then run the deployment again.** GitHub can start one on its own the first time your fork's workflows are on. The deploy stops at its first step, **Check the Google client ID**, and says so in the run's message: a site published without a Client ID can't sign anyone in, so it refuses to build one. Add the secret (and set Pages, if you haven't), then press **Run workflow** again. Anything else red: [Troubleshooting](#troubleshooting).

5. **Put it on your phone** (a minute). Open that address on your phone and add it to your home screen:
   - **iPhone or iPad (Safari)**: tap the Share icon → **Add to Home Screen**.
   - **Android (Chrome, Brave, Samsung Internet)**: tap **Install Bizlog** on the home screen if your browser offers it there, or open the ⋮ menu → **Install app** (or **Add to Home screen**).
   - **A computer (Chrome, Edge, Brave)**: the install icon at the right end of the address bar, or **Install Bizlog** in the browser's menu.
6. **Sign in and make your first business** (two minutes). Open Bizlog from its new icon, go to **Configuration** and tap **Sign in with Google**. Google will say it hasn't verified the app, which is expected, since you made it: tap **Advanced → Go to Bizlog (unsafe)** ([what that screen means](#why-you-set-it-up-yourself)). Then create your first business ([Adding a business](#adding-a-business)). Back on the home screen, **Add expense**, **Add income** and **Add mileage trip** are at the bottom, under your thumb.
7. **Another phone, a tablet, a laptop?** Repeat steps 5 and 6 with the same address and the same Google account. Your businesses are already there, and everything logged on any device lands in the same Sheet ([Backup and multiple devices](#backup-and-multiple-devices)).

> [!NOTE]
> Use the published address, not `pnpm dev`. The dev server is for working on the code: it runs on your computer, so a home-screen icon pointing at it stops working whenever the computer is off, and Google won't sign you in from a LAN address (see [Troubleshooting](#troubleshooting)).

> [!TIP]
> Until Google approves your OAuth app, expect to tap **Sign in** about once a week on each device. Entries you log in the meantime wait safely on the phone. See [Getting your app approved by Google](#getting-your-app-approved-by-google).

### Keeping your copy up to date

Updating has two halves, and only the first is yours to do. Getting a new version into **your copy** is a sync on GitHub, below. Getting it from your copy onto **your phone** is automatic: the installed app notices a newly published version by itself and offers it, so there's nothing to reinstall and no icon to re-add.

Your copy is Bizlog as it was the day you forked it. New features, fixes and, each year, the IRS's new standard mileage rate reach it when you sync:

1. Open your fork's page on GitHub. When it has fallen behind, a banner above the file list says so.
2. Choose **Sync fork → Update branch.**
3. Open the **Actions** tab. A new **Deploy to GitHub Pages** run should be going; if there isn't one, start it with **Run workflow**, as in step 4. When it turns green, your copy is publishing the new version, and your devices find it as described next.

**How your phone finds out.** The installed app is a copy of Bizlog kept on the device, which is how it opens with no signal. It asks your published address whether there's a newer one each time it's opened or comes back to the front of your screen, and again every hour while it stays open. When there is, it downloads it quietly in the background and a banner appears at the top of the screen:

> **A new version of Bizlog is ready.** [Update now]

- **Tap Update now** and Bizlog reloads into the new version in a moment. Anything you were typing is kept as a draft and comes back.
- **Or leave it.** Nothing is swapped in underneath you mid-entry, and the banner isn't a deadline: the new version takes over the next time you close the app and open it again.
- **Every device finds out on its own**, so there's nothing to do per device but tap the banner.
- **It needs a connection to look.** With no signal the app carries on as it was, and finds out the next time it's open with one.

To check which version a device is running, see the bottom of **Configuration**. After a sync, its short code (`a1b2c3d` in `0.0.0-dev-a1b2c3d`) is the one on the original repository's latest commit.

What the app can't do is see the original repository: it only knows what your copy has published. So the GitHub half is the one to remember, whenever your fork's page says it's behind. If you've synced and no banner comes, [Troubleshooting](#troubleshooting) has what to check.

Syncing is safe. Your records are in your Google Drive, not in the copy, so an update can't touch them. And because you never edit files in your fork (every setting is a repository secret or variable), a sync is always a plain update with nothing to merge. A good rhythm is whenever GitHub's banner says your fork has fallen behind, and always in January: if the trip form says it doesn't have the IRS's rate for the year yet, a sync is what brings it.

---

## Records nobody hands you

Most of what a business deducts arrives with a record attached: a card statement, an invoice, a receipt in your inbox. Two kinds don't, and they're the ones that go missing.

- **Cash purchases.** Parts from someone on Facebook Marketplace, a handshake deal, a vendor with no receipt printer. Nothing is emailed to you and no statement shows it, so unless you write it down then, it's gone. Bizlog takes the amount, who, what and why in a few seconds, with a photo of whatever you do have: the receipt, a screenshot of the listing or the chat, the item itself. When there truly is no receipt, it asks why and keeps the answer with the entry, so the gap is explained rather than hidden.
- **Business mileage.** There is no receipt for a mile; your log is the only evidence there is. The IRS asks for the date, where you went, why, and how many miles, for each business use of the car, plus the car's total miles for the year, and using the standard mileage rate doesn't waive that. Bizlog's trip form takes a few seconds at the curb: the IRS rate for that day is filled in, odometer readings are optional, and a whole delivery shift can be one entry.

Everything else (expenses with receipts, income, estimated tax payments, a home office, equipment) is there too, and each business turns on only what it uses. But if you want one reason to keep a log at all, it's these two.

## It tells you everything and never gets in your way

Your taxes are between you and the IRS. Bizlog's job is to help you with them as much as it can: it asks for what the IRS asks a proprietor to keep, explains why, flags what's missing, and shows the rule behind it. Then it steps back. **Nothing in it holds a save back over a rule, forces a choice or tells you what to claim.** A flag is information, never a gate, and what you record and how you present it is yours to decide and yours to answer for.

That applies to how honest the log is, too, and the answer is the simple one: it's honest by default and there's nothing to declare. Every entry has the day it happened and, separately, the moment you logged it, so an entry made today for something that happened last spring says so by itself, with no special mode to switch on ([more](#a-record-made-at-the-time)).

It's also why Bizlog doesn't pretend to be tamper-proof. Your records are an ordinary Google Sheet that you own, and **the app cannot prevent you from editing or clearing any column in it, including `Logged At` and `Edited At`.** It never rewrites `Logged At` itself. (Google Sheets keeps its own version history, which shows what changed and when.) What you put in front of the IRS, and how it got there, is your responsibility.

## A record made at the time

What the IRS asks for isn't a tidy spreadsheet; it's a record made **at or near the time** of the purchase or the drive. An estimate can't be deducted, and the regulations say outright that a record made at the time "has a high degree of credibility not present with respect to a statement prepared subsequent thereto", when you're working from recall. A literal diary isn't required, but a log pieced together at tax time needs much stronger corroborating evidence to carry the same weight. Bizlog makes the record at the time the easy thing to do:

- **Stamped when you tap Save, not when it syncs.** `Logged At` is the moment you saved, even with no signal, and the app never overwrites it. If you change an entry later, `Edited At` says so and the original stamp stays.
- **Saved on the phone first.** A parking lot, a basement, a back road: the entry is kept on the device and sent to your Sheet when you're back online, so a dead zone never turns into a reconstruction.
- **Late entries say so by themselves.** Logging last month's receipts today is ordinary, and there's nothing to switch on: the entry's `Date` is when it happened and `Logged At` is now, so the gap is right there in the Sheet. Bizlog shows it too: a note under the date in the form, "Added 3 weeks later" on its row in the Ledger (and how long after its date on the entry's own page), and a line in the year's summary and PDF. "Later" starts after a week, which is Bizlog's reading of the IRS's own example of a weekly log that counts as timely, not a number the IRS gives. A record made later generally needs stronger corroborating evidence, so a receipt, a card statement or a calendar entry is worth having. None of it stops you saving, and [Catch up](#catching-up-on-older-entries) brings in a whole pile of old receipts or a statement at once.
- **A clock check.** Every stamp comes from the device's clock, so if it's more than a few minutes off Google's, the home screen says so.
- **The evidence is tied to the row.** The receipt in Drive and the row in the Sheet share an Entry ID, so each is plainly the same record.
- **It's an ordinary Sheet.** Open it, filter it, hand it to your accountant. There's nothing to export _from_, because the Sheet is the log.

This makes the habit easy; it can't make a record unquestionable, and it isn't tax advice ([a community project, not a guarantee](#a-community-project-not-a-guarantee)). The rules are written out, with their sources, in [what the IRS asks for](#what-the-irs-asks-for).

## If setting it up isn't for you

Bizlog asks you to be comfortable setting it up: a one-time Google Cloud project (about ten minutes), a fork to publish, and a Google Sheet you're happy to open and look at. There's no hosted version and no sign-up, because that's what keeps your records in your hands, and nothing about how it works is hidden.

If that isn't you, it's not a failing of yours — plenty of commercial apps will do this for you. But the real answer to all of this being hard isn't a better app. The world deserves a tax system simple enough that none of this record-keeping is strictly necessary — or, better still, one that asks for nothing at all. Until then, tools like this exist to cope.

## Why you set it up yourself

**The short version:** Bizlog needs Google's permission to write to your Sheet and Drive folder. That permission comes either from an app Google has reviewed, which means someone running it and answering for it on everyone's behalf, or from a sign-in you create yourself, in your own Google account, in about ten minutes. Bizlog takes the second. It's the path with the fewest moving parts: no server, no one in the middle, and no review to wait for.

|                                    | A copy run for everyone                                                                                                                          | Your own copy                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| **Google's permission**            | Reviewed and verified: a public home page and privacy policy on a domain you own, a recorded demo, and the whole review again if a scope changes | Yours as the developer: Google lets you, and the accounts you list, sign in with no review |
| **Who is trusted with your Drive** | One codebase and one operator, for every user's account at once                                                                                  | Code you deployed (or trust whoever shared it with you), signed in to your account alone   |
| **What has to keep running**       | A service with a shared quota, support, a privacy policy that stays true, and a legal footing                                                    | A static page that costs next to nothing to host and holds none of your data               |
| **What it takes from you**         | Signing up                                                                                                                                       | About ten minutes in Google's console, once                                                |

What you give up in exchange is some convenience, and it's worth knowing before you start:

- **The one-time setup** — the part this section is about. The steps are in [Google Cloud setup](#google-cloud-setup), and a script covers the first two.
- **A sign-in that lasts about a week** on each device, until you get your own app approved by Google ([how, and what it gives you](#getting-your-app-approved-by-google)).
- **Google's "hasn't verified this app" screen**, which only means nobody has asked Google to review the app you're signing in to. You wrote it, or trust whoever shared it with you.

If you stop using Bizlog tomorrow, nothing is stranded: your records are a Sheet and a folder in your own Drive, and there's no service to shut down or account to close. For everything a shared copy would take on, see [What hosting an instance for other people would take on](#what-hosting-an-instance-for-other-people-would-take-on).

## A community project, not a guarantee

Bizlog guarantees nothing. It isn't tax advice, it isn't an accountant, and **you are responsible for your own records and your own return**. What it aims to be is _complete_: an open, community project that keeps working toward capturing every detail the tax code asks of a proprietor, correctly, with the sources written down ([what the IRS asks, and where it says so](docs/irs-rules.md)). When a rule is missing or wrong, the fix is a pull request or an issue, ideally citing the IRS's own words.

## How it works

1. **Tap Add expense, Add income or Add mileage trip.** Amount, who, what kind, and, for an expense or a trip, a photo of the receipt (or the listing, or the item, when there isn't one) — a few seconds, one-handed, works offline. For a meal it asks who it was with; for travel, where and when; for income, what kind it is and what form to expect.
2. **It lands in your Google account.** A new row in the business's Sheet, and the receipt in its Drive folder, named so the two are obviously the same record: `2026-09-15 Office Depot [a1b2c3d4].jpg` ↔ Entry ID `a1b2c3d4`.
3. **Use it however you want.** Browse and edit in the app's Ledger, or open the Sheet directly — filter it, pivot it, download it as CSV or Excel, share it with your accountant. There's nothing to export _from_, because the Sheet is the data.

Mileage trips work the same way, with the IRS's standard rate filled in for you, optional odometer readings, and a note on what counts as a business mile. A delivery or rideshare shift can be a single entry. The Summary then puts it together: income, expenses and mileage, and what's left.

**Behind on logging?** [Catch up](#catching-up-on-older-entries) brings in a box of receipts, photos on your phone, a card or bank statement or a mileage log as a list of cards you finish at your own pace, and it's the way to add something a while after it happened.

### Use as much or as little as you want

A business turns on only what it uses, and everything else stays out of the way — no buttons, no summary sections, no hints about it:

| Module                                    | What it covers                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Expenses**                              | Receipts, meals, travel, gifts and the other costs of doing business                                                                                    |
| **Mileage and vehicles**                  | Business trips at the IRS rate, and what your return asks about each vehicle                                                                            |
| **Income**                                | What you're paid: client payments, platform earnings, tips                                                                                              |
| **Estimated tax payments**                | What you pay the IRS during the year, checked against what avoids an underpayment penalty                                                               |
| **Home office**                           | The deduction for the part of your home you use for the business, the simple way or from actual expenses                                                |
| **Assets, depreciation and amortization** | Equipment and other property you keep, and the deductions that follow: depreciation, section 179, the special allowance, amortization of start-up costs |

Pick them when you create a business, and change them any time from **Configuration → Change**. Turning one off only hides it: nothing in your Sheet or Drive is touched, and what you've already logged still shows. Someone who only wants a mileage log gets exactly that. [Catch up](#catching-up-on-older-entries) offers only what the business tracks: receipts and statements for expenses and income, mileage logs and repeated trips for mileage.

## What the IRS asks for

Every entry captures what the IRS asks you to keep — as plain columns in your own Sheet, not a black box. The form explains each field where you fill it in, with a link to the source.

| The IRS asks for…                                                                              | Bizlog records…                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amount, date, and place                                                                        | `Amount`, `Date` and `Vendor / Payee` on every expense; a trip has its `From` and `To`, income its `Payer`                                                                                           |
| Business purpose                                                                               | A dedicated `Business Purpose` field and column on every expense and trip                                                                                                                            |
| A receipt (lodging at any amount, or $75 and up)                                               | The file in Drive, linked from the row's `Receipt` cell — attach one at any amount; flags the ones that need one, and records why when there isn't one                                               |
| A record made at the time                                                                      | `Logged At`, stamped when you tap Save (even offline) and never overwritten by the app, plus `Edited At` if you later change the entry                                                               |
| For a business meal: who it was with                                                           | `Meal Type` and `Business Associates`; a meal alone near home isn't deductible, and the form says so                                                                                                 |
| For travel away from home: where, and when you left and returned                               | `Travel Destination`, `Travel Start`, `Travel End`, on travel and on the meals eaten on a trip                                                                                                       |
| For income: all of it, from every source                                                       | `Amount`, `Payer`, `Kind` (client payment, platform earnings, tips, sales of goods, other income, refunds given — each mapped to its Schedule C line), `Received Via`, and which Form 1099 to expect |
| For car use: date, destination, purpose, miles                                                 | Date, From, To, Business Purpose, Miles, and the IRS rate in effect that day                                                                                                                         |
| For the car's year: when it began business use, and total, business, commuting and other miles | A **Vehicles** tab, one row per vehicle per year, with the odometer readings and the yes-or-no questions Schedule C Part IV asks; business miles come from your trips                                |

Bizlog is a logging tool, not tax advice — it's the capture layer, and it won't tell you what's deductible. See [What the IRS asks, and what Bizlog does about it](#what-the-irs-asks-and-what-bizlog-does-about-it) for the limits, and [docs/irs-rules.md](docs/irs-rules.md) for every rule with its citation.

## Minimal underpinnings

Everything is exactly this, in your own Google Drive:

```
Bizlog/
├── bizlog-businesses.json         ← your list of businesses, so a new device finds them
└── Acme Consulting/
    ├── Bizlog — Acme Consulting   ← a Google Sheet: Expenses and Mileage tabs, and the others the first time you use them
    ├── Expenses/                  ← one file per receipt (a folder if an entry has several)
    └── Trips/                     ← evidence for mileage entries
```

That's the whole system. Bizlog is a static web page that talks straight to Google from your browser; nobody runs a server, there's no account to create besides your Google one, and if you stop using the app tomorrow, your records are still sitting in a Sheet and a folder, fully readable. Switch between businesses from the top bar — each gets its own folder and Sheet. See [Sheet schema](#sheet-schema) for every column, and [Privacy and data](#privacy-and-data) for exactly what the app touches.

## Also

- **Made for the phone.** On a phone, entries are cards with a large picture of the receipt and figures you can read at arm's length, the buttons for a new entry sit under your thumb, and a form keeps **Save** on screen while you fill it in. A wider screen gets a compact list instead.
- **Works with no signal.** Entries queue on your phone and sync when you're back online.
- **Installable, and it finds its own updates.** Add it to your home screen and it opens like a native app, with an **Install Bizlog** button where your browser allows one — see [Put Bizlog on your phone](#put-bizlog-on-your-phone). Once your copy publishes a new version, the installed app notices and offers **Update now** ([how](#keeping-your-copy-up-to-date)).
- **Catch up on the past.** Bring in a box of receipts, photos or a bank statement as a list of cards to finish, whenever you have a few minutes — see [Catching up on older entries](#catching-up-on-older-entries).
- **Receipts of any kind.** Camera, photo library, PDFs and other files, or straight from Google Drive; preview them before you save.
- **Lean.** The first load is under 100 KB of gzipped JavaScript; each screen comes in as it's opened, and the PDF tools only when you open a PDF or download the year's report. It's a static site to host.

## Things to know up front

- **US only.** Categories mirror IRS Schedule C, the mileage rates are the IRS standard rates, and amounts are US dollars.
- **You set it up yourself.** Bizlog is self-hosted against your own Google account, which is what keeps your data yours ([why](#why-you-set-it-up-yourself)). The one-time setup takes about twenty minutes, about ten of them in Google's console — see [Put Bizlog on your phone](#put-bizlog-on-your-phone) for the whole path. There's no hosted instance, and none is planned.
- **Sign-in lasts about a week** until the OAuth app is approved by Google — see [Getting your app approved by Google](#getting-your-app-approved-by-google).
- **Entries are sent while the app is open and signed in.** They're safe on your phone until then.

---

## Contents

- [Who it's for](#who-its-for)
- [What it makes easy, once it's set up](#what-it-makes-easy-once-its-set-up)
- [Put Bizlog on your phone](#put-bizlog-on-your-phone) (and [keeping your copy up to date](#keeping-your-copy-up-to-date))
- [Records nobody hands you](#records-nobody-hands-you)
- [It tells you everything and never gets in your way](#it-tells-you-everything-and-never-gets-in-your-way)
- [A record made at the time](#a-record-made-at-the-time)
- [If setting it up isn't for you](#if-setting-it-up-isnt-for-you)
- [Why you set it up yourself](#why-you-set-it-up-yourself)
- [A community project, not a guarantee](#a-community-project-not-a-guarantee)
- [How it works](#how-it-works)
- [What the IRS asks for](#what-the-irs-asks-for)
- [Minimal underpinnings](#minimal-underpinnings)
- [Also](#also)
- [Things to know up front](#things-to-know-up-front)
- [Quick start](#quick-start) (on your computer)
- [Google Cloud setup](#google-cloud-setup)
- [Adding a business](#adding-a-business)
- [Renaming a business](#renaming-a-business)
- [Logging entries](#logging-entries)
- [Catching up on older entries](#catching-up-on-older-entries)
- [The Ledger — viewing and editing what you've already logged](#the-ledger--viewing-and-editing-what-youve-already-logged)
- [Year summary, PDF and receipts](#year-summary-pdf-and-receipts)
- [Sharing with your accountant](#sharing-with-your-accountant)
- [Back, Forward and links](#back-forward-and-links)
- [Installing to your home screen](#installing-to-your-home-screen)
- [Backup and multiple devices](#backup-and-multiple-devices)
- [If something happens to your Drive files](#if-something-happens-to-your-drive-files)
- [What the IRS asks, and what Bizlog does about it](#what-the-irs-asks-and-what-bizlog-does-about-it)
- [Sheet schema](#sheet-schema)
- [Deploying your own copy](#deploying-your-own-copy)
- [Development](#development)
- [Architecture at a glance](#architecture-at-a-glance)
- [Customizing](#customizing)
- [Privacy and data](#privacy-and-data)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Quick start

> **This runs Bizlog on your computer**, to try it out or work on the code. To use it on your phone day to day, follow [Put Bizlog on your phone](#put-bizlog-on-your-phone) instead: it covers the same Google setup, then publishes your copy so the phone can reach it.

Bizlog is self-hosted: you run your own copy against your own Google account, which is exactly what keeps your data yours. The one-time Google Cloud setup takes about ten minutes.

You'll need [Node.js](https://nodejs.org) 24 or newer (it's developed and deployed on 26), [pnpm](https://pnpm.io/installation), and a Google account. The repo pins an exact pnpm version in `package.json`, and pnpm switches to it by itself the first time you run it here, so any recent pnpm will do — there's nothing to match by hand. More in [Package manager and dependencies](#package-manager-and-dependencies).

```bash
pnpm install
cp .env.example .env  # then fill in VITE_GOOGLE_CLIENT_ID — see Google Cloud setup, below
pnpm dev
```

The dev server prints a `localhost` URL. Note that it ends in `/bizlog/` — that's the app's base path (see [Deploying your own copy](#deploying-your-own-copy)) — so open `http://localhost:5173/bizlog/`, not just the host and port. Sign in with Google and add your first business. Without `VITE_GOOGLE_CLIENT_ID` the app still runs, signed out, and says plainly that sign-in can't work: handy for trying the forms and the screens that don't need Google, since entries wait on the device.

To use it on your phone, see [Put Bizlog on your phone](#put-bizlog-on-your-phone). To try it on a real phone while you work on the code, see [Development](#development).

---

## Google Cloud setup

Bizlog talks to Google Sheets and Google Drive directly from your browser, with no server in between, and for that it needs its own sign-in: an **OAuth client ID**. You make one, once, in your own Google account. It takes about ten minutes, costs nothing and needs no billing. (If you fork this for your own use, you make your own; see [Deploying your own copy](#deploying-your-own-copy).)

The seven steps, in short: make a project, switch on two APIs, say who you are, add yourself as a tester, name the two permissions Bizlog asks for, create the Client ID, and keep it.

<details>
<summary>About these steps: Google's console layout, and a script for the first two</summary>

Google reorganized this part of the console during 2025–2026 into what it now calls the **Google Auth Platform** — four tabs (Branding / Audience / Data access / Clients) instead of the old single "OAuth consent screen" page. The steps below match that current layout; if Google reshuffles it again, the same four concepts (who you are, who can sign in, what you're asking for, and the actual client ID) will still exist somewhere under **APIs & Services**.

Steps 1–2 below (creating the project and enabling the two APIs) are the only parts of this Google actually exposes an API for, so they can be scripted — run `./scripts/gcp-setup.sh` if you have the [gcloud CLI](https://cloud.google.com/sdk/docs/install) installed and want to skip ahead to step 3. Everything from step 3 onward is console-only: there's no supported API or Terraform resource for OAuth consent screen configuration or client creation. (The one that used to exist for this, the IAP OAuth Admin API, was shut down entirely in March 2026 — and even before that, it only produced internal-only clients locked to IAP with no way to set JavaScript origins, so it was never actually usable for a public single-page app like this one anyway.)

</details>

1. Go to [console.cloud.google.com/projectcreate](https://console.cloud.google.com/projectcreate) and create a new project. Billing is not required for any of this. After it's created, make sure the project switcher at the top of the console actually shows your new project selected — every link below acts on whichever project is currently selected.
2. **APIs & Services → Library**: search for and enable both **Google Sheets API** and **Google Drive API**. The first time you enable an API in a project through the console, Google may show a short one-time helper asking how you'll use it — pick the option about **accessing user data** (as opposed to a service account or API key for your own app-internal data). Bizlog reads and writes the _signed-in user's own_ Sheets and Drive files, so that's the correct path either way the prompt is worded. (This prompt is a console-UI nicety only — it doesn't appear, and doesn't matter, if you enable the APIs via the script or `gcloud` directly.)
3. **Configure the consent screen** — go to [console.cloud.google.com/auth/branding](https://console.cloud.google.com/auth/branding) (or **APIs & Services → OAuth consent screen**, or search "OAuth" in the console's top search bar — all three land in the same place). A fresh project shows "Google Auth Platform not configured yet" — click **Get started** and fill in the 4-step wizard:
   - **App Information**: an app name (e.g. "Bizlog") and a support email.
   - **Audience**: choose **External** (Internal is only available inside a Google Workspace organization, and most people running this don't have one for a personal project).
   - **Contact Information**: an email for Google's own policy notices.
   - **Finish**: accept the policy and create.
4. **Add yourself as a test user** — [console.cloud.google.com/auth/audience](https://console.cloud.google.com/auth/audience) → **Test users** → **Add users** → your own Google account email. An External app starts in "Testing" status, and only accounts on this list can sign in until you publish it — everyone else gets an `access_blocked`/403 error.
5. **Add the scopes** — [console.cloud.google.com/auth/scopes](https://console.cloud.google.com/auth/scopes) → **Add or remove scopes** → use the **Manually add scopes** box at the bottom and paste in both:
   ```
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/spreadsheets
   ```
   (The app also asks for the basic `openid`, `email` and `profile` scopes so the Configuration screen can show which account is signed in. Google treats those as non-sensitive and grants them without them being listed here, so declaring them is optional.)
   → **Add to table** → **Update**.
6. **Create the OAuth client** — [console.cloud.google.com/auth/clients/create](https://console.cloud.google.com/auth/clients/create) (or the **Clients** tab → **Create Client**):
   - Application type: **Web application**.
   - **Authorized JavaScript origins**: add `https://<your-github-username>.github.io`, which is where your published copy will live. It's the origin only: no `/bizlog/` and no trailing slash. If you'll also run Bizlog on your computer ([Quick start](#quick-start)), add `http://localhost:5173` (the dev server) and `http://localhost:4173` (the production preview — see [Development](#development)) too. An origin is scheme + host + port, so each port is its own entry, and a custom domain is its own origin. Google accepts only `https://` origins and `localhost`; raw IP addresses (a LAN address, say) can never be registered.
   - **Authorized redirect URIs**: **leave this blank**. It doesn't apply here — that field is for server-side apps that get redirected back to a callback URL. Bizlog runs entirely in the browser and uses Google Identity Services' popup-based token flow, which never redirects anywhere; it only checks the JavaScript origin. (Google's own reference docs for this API spell it out directly: the redirect URI parameter is "required for redirect UX" and explicitly "ignored" by the popup flow this app uses.)
   - Click **Create**, then copy the **Client ID** (ends in `.apps.googleusercontent.com`). Unlike a server-side OAuth client, there's no secret to protect here — a Client ID is safe to embed in a public browser bundle, which is exactly what happens next.
7. Keep the Client ID. For your published copy it goes into a GitHub secret named `VITE_GOOGLE_CLIENT_ID` ([step 3 of Put Bizlog on your phone](#put-bizlog-on-your-phone)); to run Bizlog on your computer, paste it into `.env` as `VITE_GOOGLE_CLIENT_ID`.

**Optional — attaching files from Google Drive.** The **Drive** button in the attachment tray uses Google's own file Picker, which needs two more values; without them the button simply doesn't appear, and everything else works the same:

1. Enable the **Google Picker API** in the same project (**APIs & Services → Library**).
2. **Credentials → Create credentials → API key.** Restrict it: _Website restrictions_ to the same origins as in step 6, and _API restrictions_ to the Picker API. Put it in `.env` as `VITE_GOOGLE_API_KEY`.
3. Put the project's **number** (not its ID — it's on the console's project dashboard) in `.env` as `VITE_GOOGLE_APP_ID`. Google needs it to extend the app's `drive.file` access to the files you pick; without it the Picker opens but the downloads fail.

No new OAuth scope is involved — the Picker grants access to exactly the files you select, and nothing else in your Drive. Both values are safe in a public bundle, as long as the key is restricted as above.

> [!NOTE]
> **The "Google hasn't verified this app" screen** appears because the app stays in "Testing" status. It's expected — click **Advanced → Go to Bizlog (unsafe)** to proceed. It's only "unsafe" in the sense that Google hasn't manually reviewed it; you wrote the code, or trust whoever forked it to you. This project only requests `drive.file` (access to files _it_ creates — not your whole Drive) and `spreadsheets`, never your full Drive, plus the basic sign-in identity scopes (`openid`, `email`, `profile`) that show your account name.

> [!TIP]
> **Testing status means your sign-in expires after 7 days**, so you'll occasionally need to tap "Sign in with Google" again in Configuration. Getting your app approved by Google gives a better experience — see [Getting your app approved by Google](#getting-your-app-approved-by-google) below.

### Getting your app approved by Google

An OAuth app that Google hasn't approved stays in **Testing** status. That is fine for trying Bizlog out, but it is the roughest edge of the everyday experience:

|                                        | Testing (the default)                              | Approved ("In production")                |
| -------------------------------------- | -------------------------------------------------- | ----------------------------------------- |
| "Google hasn't verified this app" page | Shown at every sign-in; click through each time    | Gone                                      |
| How long a sign-in lasts               | About 7 days, then you sign in again by hand       | Stays valid until you or Google revoke it |
| Who can sign in                        | Only the accounts listed as test users (up to 100) | Anyone with a Google account              |

What that means in practice: with Testing status, every device you use needs a fresh manual sign-in about once a week, and an entry logged late in that week can sit waiting to sync until you do it. Approval makes Bizlog behave like an app that is simply always signed in. (Access tokens themselves still last about an hour either way; Bizlog renews them quietly in the background, and that quiet renewal is what the weekly expiry keeps interrupting.)

To get there, open the **Google Auth Platform** in the Cloud console, fill in the **Branding** page completely (app name, support email, a home page and a privacy policy page on a domain you own), and choose **Publish app**. Google classes the Sheets scope as _sensitive_, so it will also ask you to verify the domain and describe — usually with a short screen recording — why the app needs each scope. Review is free and typically takes days to weeks. Google changes these requirements from time to time; the console's own verification checklist is the source of truth.

It's optional for personal use, and the sign-in behaviour is the same code either way; it only changes how long Google lets a sign-in last.

### What hosting an instance for other people would take on

Everything above is about running Bizlog for yourself. Running one **for the world to use** — a single approved instance that anyone can sign in to — is a different undertaking, and it isn't something this project does or plans to. If you're thinking about it, this is what you'd be taking on:

- **Google's verification, and keeping it.** The Sheets scope is classed as _sensitive_ (the Drive `drive.file` scope is not), so Google requires brand verification (an app name and logo, a public home page and a privacy policy on a domain you own, with the domain verified) and a sensitive-scope review with a recorded demo of the whole sign-in and each scope's use. Adding or changing a scope later means doing it again. You'd have to answer Google's emails, because an app that stops meeting the requirements can lose its verification. See [Google's verification requirements](https://support.google.com/cloud/answer/13464321).
- **A privacy policy that stays true.** It has to match what the app actually does with people's data, and comply with Google's API Services User Data Policy. The [Privacy and data](#privacy-and-data) section is the raw material; you'd publish it as a page, keep it current with every change, and own what it says.
- **Trust, and the blast radius of a mistake.** One client ID means one codebase every user's Google account is trusting. The `spreadsheets` scope reaches all of a person's Sheets, not only the ones Bizlog made, so a bug, a hijacked deploy or a poisoned dependency would reach strangers' files. That means treating releases, dependency updates and the Content Security Policy as security work, not housekeeping.
- **A quota you all share.** Google's Sheets limits are per project: [300 read and 300 write requests a minute, and 60 a minute per user](https://developers.google.com/workspace/sheets/api/limits). A busy tax-season week could hit them, and Google has said it plans to start charging for use beyond the quota.
- **Being right about money.** People would rely on the mileage rates, the categories and the hints when they file. Someone has to keep them current every year as the IRS reissues its publications, and answer for it when one is wrong.
- **A legal footing.** A tool people use for their taxes, run by a person, with a disclaimer that says "not tax advice", still invites questions about terms of service, liability and support. Get a lawyer's view before you launch, and think about whether a legal entity should hold it.
- **Support.** Sign-in expiry, a Sheet someone rearranged, a lost receipt folder: with strangers as users, these become your inbox.

What you'd keep from the design: no backend means no stored user data to breach, and the hosting itself (a static site on GitHub Pages or similar) costs next to nothing.

---

## Adding a business

Open **Configuration** from the top bar, sign in, and either:

- **Create business** — type a name and tap the button. Bizlog creates a Drive folder (`<name>`, inside a single `Bizlog` folder it makes the first time), `Expenses` and `Trips` subfolders inside it, and a Sheet with `Expenses` and `Mileage` tabs, headers already filled in. You choose what the business tracks (any of [the parts above](#use-as-much-or-as-little-as-you-want)) as you create it; the tabs for the other parts are made the first time they're used. Takes a couple of seconds.
- **Add it manually** — if you already have a Sheet and folder you want to reuse, expand "Already have a Sheet? Add it manually" and paste in the IDs (the long string in the Sheet's or folder's URL). Bizlog checks that both actually exist before saving, so a typo'd ID gets caught immediately instead of on the next sync.

Prefer the files somewhere else? Drag a business's folder anywhere in Drive — into an existing folder, or one shared with your accountant. Bizlog tracks folders by ID, so it keeps working wherever they end up.

You can add as many businesses as you like. The top bar's dropdown switches between them, and whichever one is selected is where new entries go.

### Renaming a business

In **Configuration**, tap the pencil beside a business's name and type the new one; Enter or **Rename** saves it, Escape or **Cancel** backs out. Because the name is also what the business's folder and Sheet are called in Drive, renaming it renames them too — and the box shows exactly which, as you type: `Folder "Acme Consulting" → "Acme Co"`, `Sheet "Bizlog — Acme Consulting" → "Bizlog — Acme Co"`. Anyone you've shared the business with (your accountant, say) sees the new names. Nothing else is affected: the folder and Sheet keep their IDs, so every link, receipt and entry stays where it is, and your other devices pick the new name up the next time they sync.

Bizlog only renames what it named. If you've already renamed the folder or the Sheet yourself in Drive — or you added files of your own by hand — they're shown as staying as they are, and only the name in Bizlog changes. It needs a connection and a sign-in, since Drive has to be looked at first (the box says so rather than offering a rename it can't finish). If Drive refuses part-way, whatever was renamed is put back and the business keeps its name, so the two never disagree; trying again is safe. A name another business already has is refused, since the two couldn't be told apart in the list.

---

## Logging entries

From the home screen, tap **Add expense**, **Add mileage trip** or **Add income** at the bottom (only what the business tracks is offered). All three forms are built to be filled out one-handed in a few seconds, and each field has an **ⓘ** that explains what the IRS asks and why, with a link to the source:

- **Expense**: amount (numeric keypad opens automatically), vendor or payee, a category chip, how you paid, and optional attachments (see below). Works fine for a Home Depot receipt, an online order, or a cash purchase from someone on Facebook Marketplace — for the last one, a screenshot of the listing or chat is good enough evidence. The categories follow Schedule C and include the ones gig workers lean on: **Commissions & fees** (what a delivery or rideshare platform keeps), **Parking & tolls**, **Phone & internet**.
  Type a vendor you've logged before and its category and how you paid are filled in from the latest entry, with a note saying so; anything you've picked yourself stays. Last time's business purpose is offered under its box, to take with a tap. It isn't filled in for you, because the purpose is this purchase's own record.
- **Mileage trip**: miles, from/to, and a business purpose. The $/mile rate fills in automatically based on the date (see [mileage-rate.js](src/lib/mileage-rate.js), kept current by a [weekly check against the IRS](#customizing)) and is editable if you need to override it. If the table doesn't have the IRS's rate for that year yet, the form says so instead of presenting a guess as the IRS's number. A collapsed **Odometer and vehicle** section takes optional start and end readings (the miles fill in from them, and a mismatch is pointed out) and a vehicle name if you use more than one car. A round trip or a whole delivery shift can be one entry; say what it was in the purpose.

### Save what you have, finish later

No particular field has to be filled in. Type the amount and nothing else, or just snap the receipt, and save: the entry is stamped now, which is the part that can't be added later. The button stays greyed out only while there's nothing in the form at all (or while something contradicts itself, like a trip that returns before it leaves), and the line above it says why.

What's still missing of the basics (amount or miles, who or where, category, date) is said wherever the entry is listed, as **Needs amount and vendor** and the like, until you open it and fill it in. The Ledger has a **Needs details** toggle that shows just those, and the year summary and PDF count them, since their totals leave out whatever isn't there yet. In the Sheet, a figure that hasn't been filled in is an empty cell, not a 0.

A trip works the same way: save it with the starting odometer reading, add the ending one when you arrive, and the miles work themselves out.

More in this section: [Income](#income) · [Estimated tax payments](#estimated-tax-payments) · [Assets, depreciation and home office](#assets-depreciation-and-home-office) · [Vehicle details](#vehicle-details) · [Meals and travel](#meals-and-travel) · [Attachments](#attachments) · [Seeing what's going on](#seeing-whats-going-on). Behind on logging? See [Catching up on older entries](#catching-up-on-older-entries).

### Income

**Add income** logs what you were paid, in a few seconds and with no signal needed, the same way an expense is: amount, who paid, what kind, how it reached you, and which Form 1099 to expect from them. The kinds follow Schedule C: **client or customer payments, platform earnings, tips and sales** are gross receipts (line 1); a **refund you gave a customer** comes off them (line 2); **other business income** (interest on a business account, scrap sales, prizes related to the business) is line 6. Each says so when you pick it.

The form teaches as it goes. All income counts, from every source — cash and tips as well as checks and payment apps, with or without a Form 1099. A Form 1099-K shows payments before the platform's fees, so it's easiest to log what you earned before the fees and log the fees as an expense (Commissions & fees). The 1099 field notes who is likely to send you what, and the Summary adds up what you expected on each form so you can compare it with the forms that arrive in January. Income takes no attachments; keep invoices and statements where you already do.

### Estimated tax payments

Nothing is withheld from self-employment income, so tax is paid as you go, in four installments. The Summary's **Estimated tax payments** card (when the business tracks them) lists what you've paid for the year and, once you've told it last year's tax, shows what you needed to have paid by each due date and where you stand — with the due dates already moved past weekends and holidays, as the IRS does. It follows the IRS's own rule: the smaller of 90% of this year's tax or 100% of last year's (110% for higher incomes), a fourth of it by each date, with a late payment going toward the earliest installment still short. Logging a payment records the date, amount, tax year, how you paid and the confirmation number. **It shows where your payments stand; it doesn't say whether a penalty is owed**, because Bizlog can't know your tax for the year. Like vehicle details, these are saved straight to the Sheet, so they need a connection and a sign-in.

### Assets, depreciation and home office

Something you buy to keep using — a laptop, an espresso machine, furniture, a building — is usually deducted over several years, or partly at once, rather than as an expense. The **asset register** takes what it is, what kind of property, what it cost, when it was acquired and put in service, and how much of it you want to expense now (section 179) or whether to take the special allowance. The form shows what it deducts as you fill it in; the Summary shows each year's depreciation (Schedule C line 13) and amortization (Part V), and takes them off the profit figure. Start-up costs and bought intangibles are amortized over 15 years. Everything it does follows the IRS's publications, and is tested against Publication 946's own worked examples to the dollar. **It's a worksheet for your preparer and Form 4562**: it doesn't do vehicles, the section 179 income limit, or a sale's gain or loss, and says so where it matters.

The **home office** module takes one record a year: the simplified method ($5 a square foot, up to 300) or actual expenses (the space's share of what the home costs, plus depreciation of the building), checked against the business's profit, which limits it.

Both are year-end style records, so like vehicle details and tax payments they're saved straight to the Sheet and need a connection and a sign-in.

### Vehicle details

Anyone who claims the standard mileage rate answers a few questions about the vehicle on their return (Schedule C, Part IV): when it began business use, how many of the year's miles were business, commuting and other, and four yes-or-no questions. The **Summary** shows each vehicle's year as those lines, one by one: the business miles come from your trips, and **Add the details** takes the rest — with each question explained as it's asked, "other" miles worked out for you from the odometer, and a new year starting from last year's answers. They're saved in the Sheet's **Vehicles** tab and carried into the PDF report. Saving needs a connection and a Google sign-in, since it's a year-end record rather than something you log in a car park; what you've typed stays put if a save fails, and nothing is written over a row someone changed in the Sheet meanwhile.

### Meals and travel

The IRS allows a business meal at 50% in two situations only, and asks you to be able to show which one it was — so choosing the **Meals** category asks:

- **With a business associate** — a customer, client, supplier, employee, partner or adviser, existing or prospective. It asks who, and how they relate to your business.
- **Away from home overnight** — your own meals on a business trip. It asks where the trip was and the dates you left and returned.

A meal you eat alone near home isn't deductible, however long the day (a lunch between deliveries, say), and neither is entertainment; the form says so right where you'd otherwise assume it is. The **Travel** category asks for the same trip details. None of it blocks a save — you may be standing at a counter — but a record without it is flagged on the form, in the Summary's "Worth a second look", and in the PDF report.

Gentle checks run as you save, and none of them ever blocks you:

- **Possible duplicates.** Before an entry is saved, it's compared with what this device knows — entries waiting to send or just sent, the last Ledger read (so entries logged on other devices count), and the receipt copies it keeps. It looks for the same amount at the same place on the same day (vendors are compared loosely: "The Home Depot #4412" matches "Home Depot"), the same business purpose a few days apart, and the **same receipt file attached twice**; for trips, the same route and distance (the return leg of a round trip isn't a match). Someone who buys the same coffee every morning isn't asked about it. A match shows what it found and offers _Save as a separate entry_; cancelling leaves the form as it was.
- **Receipts.** The IRS asks for a receipt for lodging at any amount and for other expenses of $75 or more. The expense form notes it when that applies and nothing is attached, and the Ledger flags those entries (_Needs receipt_, with a filter and a count) until one is added.
- **When there's no receipt to be had.** Under the note, **I don't have a receipt** asks why — _Lost, or never given one_, _Transportation — receipt not readily available_ (the case Publication 463 names), or your own words — and that clears the flag. The reason is saved with the entry (in the Sheet's `No Receipt Reason` column), is searchable in the Ledger, and is listed in its own section of the year's PDF report, so an accountant sees every expense that went without and why. It doesn't pretend the receipt exists: the PDF's Receipt column says _Excused_ rather than _Yes_, the Summary counts those expenses separately, and attaching a receipt later replaces the reason.

**Nothing you're typing is lost.** What you've entered in an expense, trip or income form, and any files attached, is kept on the device as you go. If the page is lost partway through — the phone hands its memory to the camera app, you swipe the app away, a new version loads, something breaks — Bizlog reopens the form as you left it (when that was within the last 15 minutes) or offers it back the next time you tap **Add expense**, **Add mileage trip** or **Add income**, with a **Start over** button. A date you never picked is today's date again, not the day you started. It goes when you save the entry or choose to discard it.

### A little of what the IRS expects, where you are

Beyond meals and vehicles, the forms say what's worth knowing as you go. Pick **Contract labor** and it mentions the 1099-NEC; **Equipment & tools**, depreciation and the $2,500 safe harbor; **Business gifts**, the $25-a-person limit (the Summary adds each person's up for you); and so on, each with a link to the IRS. Fields explain themselves too: what to enter as an amount when something is partly personal, why the date is the day it happened, why a card used only for the business helps. The Summary points out contractors you've paid enough to need a 1099-NEC and large equipment purchases, and folds away a reminder of what else is expected of a business owner — reporting all income, self-employment tax, estimated tax dates, how long to keep records. Deleting something that's in your Sheet reminds you about that last one. It's all in [`categories.js`](src/lib/categories.js) and [docs/irs-rules.md](docs/irs-rules.md), where it's easy to correct.

### Attachments

The expense and trip forms have an attachment tray (income takes no attachments). Add several files (up to 10 per entry, each up to 25 MB by default — see below to change that) from any of these, then review them before saving:

- **Camera** opens the camera directly (phones and tablets).
- **Photos** picks from your gallery — so a screenshot of an online order confirmation is as easy to attach as a snapshot of a paper receipt.
- **Browse files** picks anything: PDFs, Word and Excel documents, CSVs, text files. On a computer you can also drag files straight onto the tray.
- **Drive** picks from your Google Drive (when configured — see [Google Cloud setup](#google-cloud-setup)). Google Docs, Sheets and Slides are converted to PDF as they're attached.

Every file shows up as a preview you can recognise at a glance — a photo's own picture, a PDF's first page (with a page count), a color-coded tile for everything else (red PDF, blue DOCX, green XLSX) — with its name and size underneath. **Tap any preview to see the whole thing**: images zoom, PDFs scroll page by page and zoom sharply, text files show their text, and anything else (a Word file, say) opens in whatever app your device has for it. It's meant for the last check before you save — is the total legible, is it the right invoice. Swipe or use the arrows to move between files; **Remove** drops one.

Photos are automatically resized (long edge capped around 1600px) and re-encoded as JPEG the moment you attach them — plenty for a legible receipt, a fraction of the size of a full-resolution phone photo, and friendlier to a mobile data connection. Everything else is attached exactly as it is.

Tap **Save** and you're done — the entry is queued immediately, even if you're offline, and syncs to your Sheet and Drive in the background. The home screen lists what you've logged on this device, with the details that matter (category and payment method, or a trip's purpose), whether each entry is still waiting to sync, and — under any entry with attachments — a thumbnail for each file and a count ("2 files · 43 KB"). Tap a thumbnail to open the file in the same full-size viewer. Before an entry syncs the files open instantly from the device; after it syncs they're fetched from Drive the first time you open them (so that needs a connection), one file at a time. Where do they live? Expense files go in the business's `Expenses` folder and mileage-trip files in its `Trips` folder. Either way, a single file sits directly in the folder, and an entry with several files gets its own subfolder there, named like `2026-11-09 Home office to Henderson site [3b86725b]`.

### Seeing what's going on

A status strip at the top of the home screen always says whether your entries are getting sent — and if something is in the way, _why_, with the one button that fixes it: **Offline** (entries wait on the device and send by themselves), **Google session expired** or **Not signed in** (tap **Sign in**), **N failed to sync** (tap **Retry all**), or simply **All synced** with the time of the last sync. Google's access tokens last about an hour; the app renews them quietly whenever it can, and only asks you to tap when Google insists.

If this device's clock is more than a few minutes off Google's, the home screen says so. Every entry is stamped with the device's time, and the IRS asks for records made at or near the time, so a clock that's hours or days out is worth fixing before more entries carry its stamp. (Setting it to update automatically in the device's Date & Time settings does it.)

Tap the strip for **Sync & activity**: the state of the connection, your Google session and the queue; when the last sync was attempted, what triggered it and what happened; and a running log of everything the app has done (saved, uploaded, synced, skipped and why, failed and why). **Copy report** puts the same picture on the clipboard as plain text, for sending to whoever is helping you.

The home screen's list has **All / Expenses / Trips / Income** toggles (with counts, and only for what the business tracks or already has entries of) above it; the choice is remembered. Tap any entry to open its page:

- its status, and for one that hasn't synced, exactly why — including the full error and the step it failed on — with **Retry now** or **Sign in** right there;
- its details, its files as real previews (tap one for the full-size viewer), and the record of when it was logged and synced, with its Entry ID;
- **Sheet · row N** and **Files in Drive** links that open the right place directly. For a synced entry the app looks it up in the Sheet by Entry ID, which is also a check that it's really there — if the row has been deleted or moved, the page says so;
- **Edit** and **Delete**. An entry still waiting on the device is edited (files included) or discarded locally; a synced one is edited or deleted in the Sheet itself. Files already in Drive stay there unless you switch on moving them to Drive's trash in the delete confirmation (see [The Ledger](#the-ledger--viewing-and-editing-what-youve-already-logged)).

If an entry has been attempted before, the app checks the Sheet for its Entry ID before adding the row again, so a sync that was interrupted or whose response was lost can't create a duplicate.

---

## Catching up on older entries

Most people start with a backlog: a box of receipts, photos on their phone, a card or bank statement, last year's mileage log. **Catch up** is how all of that comes in, and how you add anything a while after it happened. It's the line under the buttons on the home screen (or a row of its own while something is waiting).

**How it works.** You choose a source. Bizlog turns what's in it into **cards** on a list kept on your device. You finish the cards one after another in the same forms as any other entry, so each has the same questions, receipts and checks. Nothing reaches your Sheet until you save a card, and both the list and what you've typed into a card survive closing the app, so a shoebox can be a week of ten-minute sittings.

| Bring in…                        | How                                                          | The card then asks for…                                                       |
| -------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Receipts and photos              | Pick many at once, or take a photo                           | Amount, vendor, category and the date the receipt shows                       |
| A card or bank statement (CSV)   | Tick the lines that were for the business                    | Category, and the business purpose (and a receipt where the IRS asks for one) |
| A mileage log (CSV)              | Tick the drives that were for the business                   | The business purpose, if the log had none                                     |
| A drive you made again and again | **Repeat a trip**: the route, how often, then tick the dates | A look at each, since a pattern isn't a record                                |

Catch up offers only what the business tracks (see [Use as much or as little as you want](#use-as-much-or-as-little-as-you-want)).

### Receipts and photos

Pick as many as you like, or take a photo. Each becomes a card with its file attached, shown at the top of its form so you can read the amount, vendor and date off it as you type (tap it for full screen). Photos are shrunk like any attachment. A file picked twice (or the same receipt from two places), or one already attached to an entry, is left out, and the message says how many and why. A picture taken with **Take a photo** may exist only in Bizlog until its card is saved, since many phones don't add it to the gallery, so removing such a card says so first. A file's own date is offered only when it's more than a day old (a camera shot of an old receipt is dated today, which says nothing), and the card says it's the file's, so you check it against the receipt.

### A statement

Export it from your bank's or card's website as CSV. Bizlog works out which column is the date, the description and the amount, and **which sign means money you spent** (a checking account shows it as negative, an Amex export as positive). For the sign it goes by a column marking debits and credits, wording such as a payout or a card payment, or a running balance, where the file has one, and otherwise takes the commoner sign for spending. It shows both guesses and lets you change either.

Then you tick the lines that were for the business. Nothing is ticked to begin with. You can search ("Home Depot") and tick everything that matches, and money coming in can become income. Each ticked line becomes a card with its date and amount and the bank's own wording (kept in Notes) filled in.

A line you don't tick is offered again next time, so you can go through a statement a few names at a time. Once you're done with it, tick **Leave out the unticked lines** and they won't be asked about again.

A statement shows that you paid, not what it was for, so each card still asks for the business purpose. Lines that look already logged, were logged from an earlier import, are already on the list, or were left out are marked and tucked away, so a second statement that overlaps the first shows only what's new. The check is the amount and a date close by, so the same purchase under two names shows as "same amount on…" and is left for you to judge.

### A receipt and its statement line

If you bring in both, one purchase is two cards, and finishing both would log it twice. Make them one:

- **From either card.** On a receipt's card, **Match a line on your statement**; on a line's card, **Attach a receipt from your list**. The likeliest are listed first. The merged card has the line's amount, vendor and date with the receipt attached, and anything you'd typed on the receipt wins (including a date you entered: the day you paid, where a statement may show the day it posted). **Separate them** puts both back.
- **When you save.** If a receipt's amount matches a line on your list dated within a week, Bizlog asks whether they're the same purchase before saving.
- **If it's already logged without a receipt** (from its statement line, or at the time), saving the photo offers to add it to that entry instead of logging a second one. The entry keeps its details and its `Logged At`; only what it had blank is filled in. If it's already in your Sheet, the addition is sent like any other edit, so `Last Edited` says when, and it waits if you're offline or signed out.

Bizlog only suggests. Two purchases can share an amount, so nothing is merged unless you say so.

### A mileage log

A log from a mileage app or a spreadsheet works if each drive is a row with a date and a distance. Bizlog finds the date, from, to, distance, purpose, vehicle and odometer columns by their names (and by what's in them, when there's no header), and shows what it found so you can correct it. A distance in kilometres is converted to miles, to a tenth, since the IRS rate and Schedule C count miles.

If the file marks each drive business or personal, the business ones start ticked and the personal ones are labelled; if it doesn't, nothing is ticked. Each ticked drive becomes a card with its miles, route, date, purpose, vehicle and odometer readings, and the IRS rate for its date comes from the form as it does for any trip. Rows you've logged already, have on the list or left out before are marked and tucked away, the same way a statement's are.

### A drive made again and again

**Repeat a trip** is for the regular run: to the same client every Tuesday, to the same supplier once a month. Say what the drive was once (from, to, miles, purpose, and the vehicle if you use more than one), choose how often (every week, every other week, or a day of the month) and the dates it covers, and Bizlog lists the dates that fits. Each date is ticked; **untick the ones you didn't make it**. Dates already logged or on your list are marked and not ticked.

A pattern isn't a record. The IRS asks for each use of the car, and a log put together afterwards needs evidence to back it up, such as a calendar entry or a client's invoice, so the sheet says so, and every card says it came from a pattern and opens in the trip form to be checked. Bizlog only saves the dates you chose.

### Finishing cards

**Save and next** logs the entry (offline, like any other) and opens the next card. When you've logged a vendor, payer or route before, its category, how you paid and its business purpose (or a trip's purpose and vehicle) are filled in from the latest entry, and the card says so. That happens when a card opens with a name, and as you type one (the name box suggests those you've used). **Not now**, beside Save, keeps the card and goes to the next; ✕ or Back keeps it and returns to the list. **Remove** takes it off after saying exactly what that does and doesn't. The home screen says how many cards are left.

A card never starts with a guess at something that could be wrong: a statement line or a photo has no category until you choose one, and a card with no date can't be saved until you enter it.

### What the entries say

Entries made this way carry the date the thing happened and are logged as of today, so [they read as added later](#a-record-made-at-the-time), and nothing has to be declared. Catch up says so once at the top instead of on every card.

### What Catch up can't do

- **CSV only.** Statements and mileage logs come in as CSV, up to 5,000 rows and 5 MB at a time. A PDF statement or a map's timeline export can't be read, and Bizlog doesn't connect to banks.
- **The file isn't kept.** Bizlog reads it in your browser and doesn't store or send it; keep it where you keep your statements. The line each entry came from is noted in its Notes.
- **Lines you left out or logged are remembered on this device only**, so a second device asks again (and still marks what looks already logged).
- **Matching goes by amount and date.** Bizlog doesn't read receipts, so a tip or a split payment that changes the total has to be matched by hand.
- **Repeat a trip lists up to 400 dates** at a time.

---

## The Ledger — viewing and editing what you've already logged

Tap **Ledger** in the top bar to see everything logged for the current business — not just the recent local activity on the home screen, but the full history, read straight from the Sheet. It's grouped by month with a running total (expenses and miles) per month, searches across vendor/route/purpose/notes, and filters by type, by **Needs receipt** and, when something was saved unfinished, by **Needs details**.

The Ledger opens at once from the copy saved last time (it says how old it is) while the fresh one loads, and it's what you see with no connection. Only as many rows as you've scrolled to are drawn, so a business with years of history opens as fast as a new one; month totals are always worked out over everything.

Tap any entry to open it in the same form used to create it, fields already filled in. The entry is read from the Sheet fresh when you open it, receipt link included. Whatever's already attached shows as a "Current attachment" tile that opens in Drive; files you add are added to it, not swapped in for it. Save writes straight back to that row in the Sheet; delete removes the row entirely. Attached files stay in Drive by default — deleting the row is not automatically a decision to delete the evidence — but the confirmation has a switch to move them to Drive's trash too (recoverable there for 30 days). The switch only appears for files Bizlog can confirm sit in this business's own Expenses or Trips folder, so a link someone pasted into the Sheet to a folder of their own is never touched.

**Editing offline.** With no connection (or not signed in), an edit or delete of an entry already in the Sheet is kept on the device and sent when Bizlog can reach the Sheet; the entry shows _Edit waiting_ / _Delete waiting_ meanwhile, and Undo is always there. Several edits to one entry fold into one. Before a waiting change is applied, the row is checked against what it looked like when you started: if someone changed it in the Sheet meanwhile (say your accountant fixed a category), nothing is overwritten — the entry shows _Needs your decision_ and you choose _Keep the Sheet's version_ or _Keep my version_. An entry logged before entries had IDs can't be changed offline (there's nothing to find its row by afterwards).

Because rows can move — you, or anyone else with access, can sort, filter, insert, or delete rows directly in the Sheet at any time — Bizlog re-reads a row immediately before writing to it. If it's no longer where it was, it's found again by its Entry ID and the write lands on the right row; if it's been changed in the Sheet since you opened it, or deleted, it refuses with a clear message rather than overwriting someone's work.

With this, the Sheet and Drive folder are the storage layer — genuinely just plumbing — and Bizlog is the only interface you need day to day. Opening the Sheet directly still works fine whenever you want to (a pivot table, a one-off filter, handing it to an accountant), it's just no longer the only way to fix a mistake.

---

## Year summary, PDF and receipts

**Summary** in the top bar adds up a year: income, expenses and mileage, and what's left (income less deductible expenses, mileage and any depreciation, amortization or home office deduction — a worksheet figure for your preparer, not a tax calculation); expenses by category (with the Schedule C line each usually lands on — a pointer for your accountant, not a filing position), month by month, the mileage deduction, meals at their 50% limit, and what's worth a second look (expenses missing a receipt; entries logged more than a week after their date; gas logged on top of the standard mileage rate, which is meant to replace it). It's worked out from the Ledger's saved copy, so it works offline.

- **Download PDF** — a report to hand over: the summary page, then every entry of the year, with whether it has a receipt (yes, no or excused) and its Entry ID.
- **Receipts for the year** — every file attached to that year's entries as ZIP files, named like they are in Drive, with an `index.csv` matching each file to its entry. It checks what's there and how big it is before downloading anything; a big year is split into several archives of whole entries (phones only allow a download from a tap, so each is saved with its own button). A file that can't be fetched, or arrives incomplete, is left out and listed in `MISSING.txt` rather than silently dropped.

## Sharing with your accountant

**Configuration → the share icon** on a business gives someone access to its Drive folder — the Sheet and every receipt, including ones added later — as _View only_ or _View and comment_. Google emails them an invitation; they don't need Bizlog. It shows who has access (including a warning if the link is open to anyone) and lets you end it. Editing access isn't offered on purpose: someone editing rows in the Sheet is what the Ledger's checks exist to catch, and they can always make their own copy.

---

## Back, Forward and links

Each screen has its own address — `/#/ledger`, `/#/summary`, `/#/catch-up`, `/#/configuration`, and the bare address for home — so the browser's Back and Forward buttons (and the Back gesture on a phone) move between screens, a reload stays where you were, and a bookmark opens the screen it was taken on. The address is a hash rather than a path because the app is a static site: GitHub Pages has nothing to answer `/ledger` with, and a hash needs no server and works offline in the installed app.

Wherever the app says you need to sign in and there's no button to do it there (the Summary, a Ledger showing its saved copy), the words are a link to Configuration, which is where signing in happens; Back then returns you to where you were.

Dialogs are part of the history too. A form, a confirmation or a file preview adds one entry while it's open, however many are stacked, so Back (or the Back gesture on a phone) closes the top one first, then the next, and only then leaves the screen. Back does exactly what the ✕ and Escape do: a delete that's running can't be backed out of, and a form with something entered asks before throwing it away — **Discard what you've entered?**, with _Keep editing_ as the default — whichever way you leave it (Back, ✕ or Escape). A tap outside a form that holds something entered doesn't close it at all — the form just nudges — and neither does dragging to select text and letting go outside it; on an empty form a tap outside closes it. A dialog that closes because you saved or deleted gives its history entry back, so Back goes where it would have gone.

Dialogs fade out as they fade in. (With "reduce motion" set on the device, neither animates.)

## Installing to your home screen

The steps are in [Put Bizlog on your phone](#put-bizlog-on-your-phone) (step 5). What's worth knowing once it's installed:

- **The Install button.** When your browser says Bizlog can be installed (Chrome, Edge, Samsung Internet and other Chromium browsers do; Brave may), an **Install Bizlog** line appears on the home screen and a card in **Configuration** has the same button. **Not now** puts the home screen's line away for good; the card stays until Bizlog is installed. Safari and Firefox never say, so there's no button: Configuration tells you where that browser keeps its own command (Share → **Add to Home Screen** on an iPhone or iPad, File → **Add to Dock** in Safari on a Mac). If the button is missing in a browser that can install, the browser's menu always has the command, and installing that way works just as well. Open from the icon and the card is gone.
- It opens full-screen, without browser chrome, and stays signed in between launches (subject to the 7-day re-auth note above).
- **Sign in inside the installed app.** On an iPhone or iPad, a home-screen app keeps its storage separate from Safari's, so it starts signed out even if you'd signed in in the browser. Sign in once there and your businesses come back from Drive ([Backup and multiple devices](#backup-and-multiple-devices)).
- **Updates find you.** The installed app looks for a newer published version each time it's opened or comes back to the front, and every hour while it stays open, and a banner at the top offers **Update now** when one has been downloaded. There's nothing to reinstall ([how it works](#keeping-your-copy-up-to-date)).
- To try the install flow while you're still developing, without deploying, see [Development](#development).

---

## Backup and multiple devices

Your list of businesses (their names and Drive/Sheet IDs) is kept in two places: your browser's local storage on each device, and a small file, `bizlog-businesses.json`, in the **Bizlog** folder in your Drive. Sign in on a new phone or laptop and your businesses are there. Each sync merges the two (the more recently changed copy of a business wins, and a business you remove on one device stays removed everywhere), so devices that were offline never overwrite each other; **Configuration** shows when it last synced, and has a **Sync now** button. A business removed elsewhere is kept on a device that still has work for it that isn't in the Sheet: entries or changes waiting to send, or cards on its [Catch up](#catching-up-on-older-entries) list. Removing a business discards all of that along with the rest of what the device kept for it, and says how much there is before you do. If the file can't be read (say it was edited by hand), syncing stops rather than overwriting it, and says why.

**Export config** still downloads a JSON copy as a file backup, and **Add from file** adds the businesses in one — it only ever adds, since with the shared list a business dropped by an import would just come back at the next sync.

---

## If something happens to your Drive files

Bizlog keeps an eye on each business's four pieces — its folder, the `Expenses` and `Trips` folders, and the Sheet — and says so as soon as one is in the trash or gone, instead of letting a raw Google error turn up later. The status strip at the top of the home screen turns into a warning with a **Fix this** button (the same warning appears on the Ledger, on the entry's page, and next to the business in Configuration). Entries you log meanwhile are kept on the device, **held rather than failed**, and go out as soon as the files are back.

What the fix offers depends on what was found:

| What happened                                    | What you can do                                                                                                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **In the Drive trash** (you deleted the folder)  | **Restore from the trash** — one tap, and everything comes back exactly as it was. Nothing is re-created, nothing is lost.                                                                   |
| **Gone for good** (trash emptied)                | **Rebuild in Drive** — makes new folders and a new Sheet for just what's missing, and keeps what's still there, and re-adds earlier entries with their receipts (from the on-device backup). |
| **A bit of each**                                | **Restore and rebuild**, in one go.                                                                                                                                                          |
| **Every file "gone" at once**                    | Check the account first: Drive reports another account's files as not found. The fix shows who you're signed in as, with **Use a different account**.                                        |
| **The Sheet lost its Expenses or Mileage tab**   | **Put the tabs back**, headers included.                                                                                                                                                     |
| **You'd rather use a different Sheet or folder** | **Use another…** on any row opens Google's file picker (needs the Drive picker set up — see [Google Cloud setup](#google-cloud-setup)).                                                      |

### Receipt backups on this device

Once a receipt reaches Google Drive, Bizlog keeps a copy of it (and of the entry) on your device, in its own storage, until you delete it. That's what lets a rebuild put things back properly: after a **Rebuild**, the earlier entries are added to the new Sheet oldest-first with their original IDs and "Logged At", and their receipts are uploaded again into the new folders. Entries that were still waiting to send are never lost either — they upload into the new folders.

Backups are **on by default**, and you control them in **Configuration → Receipt backups**:

- **Storage used** is shown (files and size).
- **Delete receipt copies to free up space** drops the on-device copies of the files. The receipts stay in Drive and in your Sheet; what you give up is the ability to restore them if Drive ever loses them. The entries themselves are still remembered.
- **Turn backups off** stops keeping copies of new receipts, after a plain warning: Drive becomes the only place a sent receipt exists, and if that folder is deleted for good or the account is lost, nothing can bring it back.

If a receipt _can't_ be recovered — backups were off, the copy had been deleted, or the entry was sent before backups existed — the entry is added back without it and **says so**: on the home list ("Receipt not recovered — why?") and on the entry's page, with the reason, whatever small preview it still remembers, and the way out (attach the receipt again with **Edit**).

**Start over** deletes the on-device copies for that business too, after telling you how many receipt files that is.

Rebuilding only the `Expenses` or `Trips` folder (the Sheet still being there) makes new empty folders but does not re-upload old receipts or fix the links in existing rows; use **Start over**, or attach the receipts again by editing the entries.

---

## What the IRS asks, and what Bizlog does about it

Bizlog is built around what the IRS asks a proprietor to keep — but it's a logging tool, not tax advice, and this isn't tax advice either. It guarantees nothing, and you are responsible for your own records and your own return. Talk to a tax professional about your situation. With that said, here's what it's designed around; [docs/irs-rules.md](docs/irs-rules.md) has every rule with its citation, what's still unsettled, and what Bizlog doesn't model.

- **Every expense** (Treas. Reg. §1.274-5, and the general recordkeeping rules under IRC §6001): the amount, date, place and business purpose, made at or near the time. A receipt is required for lodging at any amount and for other expenses of $75 or more; under that, a contemporaneous written record is generally enough, which is what a same-day entry is. Bizlog captures all of it, and lets you attach a photo at any amount, which matters most where you're least likely to have a formal receipt — cash purchases, private-party buys, Facebook Marketplace.
- **Meals** (IRC §274(k), (n); Treas. Reg. §1.274-12): 50% of the cost, tax and tip included, and only when it's with a business associate or on a trip that takes you away from home overnight. Bizlog asks which, and who. Entertainment isn't deductible.
- **Travel away from home** (Pub. 463, ch. 1): where you went, the dates you left and returned, and why. Bizlog asks for the first two on travel and on meals eaten on a trip.
- **Car and mileage** (Pub. 463, ch. 4 and 5): for each business use, the date, destination, purpose and miles, kept at or near the time, plus the year's total miles. Commuting between home and a regular workplace doesn't count. The standard rate covers gas, repairs, insurance and depreciation, but not parking and tolls, which are deducted on top (Bizlog has a category for them). The rate table follows the IRS's by effective date, including the mid-year change that took effect July 1, 2026.
- **"Contemporaneous"** means logged at or near the time of the expense or trip, not reconstructed months later from memory. The regulation says a contemporaneous log isn't required, but that a record made at or near the time "has a high degree of credibility not present with respect to a statement prepared subsequent thereto", and that anything not made then needs stronger corroborating evidence (Treas. Reg. §1.274-5T(c)(1)). The point of Bizlog is to make logging at the time the easy option instead of the annoying one. Bizlog doesn't stop you logging late: it keeps the date and the moment you logged it apart, so a later entry reads as one, and labels it past a week.

What it doesn't do: it won't tell you whether something is deductible, handle actual-expense vehicle deductions, the standard meal allowance or cost of goods sold, or replace a bookkeeper. Depreciation and the home office deduction are worksheets for your preparer, with limits ([Known limitations](#known-limitations) lists them). It's the capture layer — a clean, timestamped, evidence-backed log that makes doing your taxes (or handing this to your accountant) far less painful.

---

## Sheet schema

Each business's spreadsheet has an **Expenses** tab and a **Mileage** tab, and more that are made the first time they're used — **Income**, **Vehicles**, **Tax Payments**, **Tax Years**, **Assets** and **Home Office** — so a business that never tracks income never has the tab:

**Expenses**

| Date | Vendor / Payee | Amount | Category | Payment Method | Business Purpose | Receipt | Notes | Logged At | Entry ID | Edited At | No Receipt Reason | Meal Type | Business Associates | Travel Destination | Travel Start | Travel End |
| ---- | -------------- | ------ | -------- | -------------- | ---------------- | ------- | ----- | --------- | -------- | --------- | ----------------- | --------- | ------------------- | ------------------ | ------------ | ---------- |

**Mileage**

| Date | From | To  | Business Purpose | Miles | Rate ($/mi) | Amount | Evidence | Notes | Logged At | Entry ID | Edited At | Vehicle | Odometer Start | Odometer End |
| ---- | ---- | --- | ---------------- | ----- | ----------- | ------ | -------- | ----- | --------- | -------- | --------- | ------- | -------------- | ------------ |

**Income** — one row per payment received:

| Date | Payer | Amount | Kind | Received Via | Form Expected | Description | Notes | Logged At | Entry ID | Edited At |
| ---- | ----- | ------ | ---- | ------------ | ------------- | ----------- | ----- | --------- | -------- | --------- |

`Kind` is one of the kinds above; a refund given is entered as a positive amount and subtracted in the Summary. `Form Expected` is your note of which Form 1099 the payer is likely to send.

**Tax Payments** and **Tax Years** (made when estimated tax is used) — one row per payment, and one per tax year holding last year's tax and the other figures the estimate needs:

| Date Paid | Amount | Tax Year | Method | Confirmation | Notes | Logged At | Entry ID | Edited At |
| --------- | ------ | -------- | ------ | ------------ | ----- | --------- | -------- | --------- |

| Tax Year | Prior-Year Tax | Prior-Year AGI Over Limit | Prior-Year Had No Tax | Expected Tax This Year | Withholding This Year | Notes | Logged At | Entry ID | Edited At |
| -------- | -------------- | ------------------------- | --------------------- | ---------------------- | --------------------- | ----- | --------- | -------- | --------- |

**Assets** — one row per asset (equipment, a building, start-up costs, an intangible):

| Description | Class | Date Acquired | Date Placed In Service | Cost | Business Use % | Section 179 | Special Allowance | Election | Disposed On | Notes | Logged At | Entry ID | Edited At |
| ----------- | ----- | ------------- | ---------------------- | ---- | -------------- | ----------- | ----------------- | -------- | ----------- | ----- | --------- | -------- | --------- |

**Home Office** — one row per tax year:

| Tax Year | Method | Office Square Feet | Home Square Feet | Months Used | Mortgage Interest | Real Estate Taxes | Insurance | Rent | Repairs | Utilities | Other Expenses | Home Cost Without Land | First Used For Business | Carryover From Last Year | Notes | Logged At | Entry ID | Edited At |
| -------- | ------ | ------------------ | ---------------- | ----------- | ----------------- | ----------------- | --------- | ---- | ------- | --------- | -------------- | ---------------------- | ----------------------- | ------------------------ | ----- | --------- | -------- | --------- |

The asset register's class names, the Section 179 amount, the special-allowance choice and the dates are what the depreciation worksheet reads, and the home office's method, areas and expenses are what its deduction is worked out from, so don't rearrange them.

**Vehicles** — one row per vehicle per year:

| Year | Vehicle | Placed In Service | Odometer Start | Odometer End | Commuting Miles | Available Off-Duty | Other Vehicle Available | Has Evidence | Evidence Written | Notes | Logged At | Entry ID | Edited At |
| ---- | ------- | ----------------- | -------------- | ------------ | --------------- | ------------------ | ----------------------- | ------------ | ---------------- | ----- | --------- | -------- | --------- |

The columns map to Schedule C, Part IV (see [docs/irs-rules.md](docs/irs-rules.md)): the year's miles are the two odometer readings, "other" miles are what's left after the trips' business miles and the commuting miles, and the three answers are `Yes` or `No` (`Evidence Written` only when there is evidence).

`Receipt` and `Evidence` are clickable links straight to the file in Drive — or, when an entry has more than one file, to a folder holding them. `Logged At` is when you actually tapped Save — captured the moment you logged it, even if the phone was offline and the sync itself didn't happen until later — which is exactly the timestamp that matters for showing an entry was made contemporaneously; the app never overwrites it, including on a later edit. (It's your Sheet, so you can edit any cell in it; see [It tells you everything and never gets in your way](#it-tells-you-everything-and-never-gets-in-your-way).) Compare it with `Date` and you can see how long after the fact an entry was made. `Entry ID` is a short code that also appears in the matching evidence file's filename in Drive (see [File naming](#file-naming) below), so a receipt and its row are always obviously the same record — never left as an exercise in matching dates and vendor names by eye. It's written as forced text, like the dates: about one in forty IDs is all digits, and Sheets would otherwise turn `00123456` into the number 123456 and the row could never be matched again (rows written before this fix are read back correctly, with their zeros). `Edited At` is blank until the entry is edited through the Ledger, then shows when that last happened.

`No Receipt Reason` is empty unless an expense the IRS wants a receipt for went without one and you said why (see [Logging entries](#logging-entries)). It is never filled in beside a linked receipt.

The rest are empty unless they apply. `Meal Type` is `Business associate` or `Travel` and only on a meal; `Business Associates` says who a business meal was with. `Travel Destination`, `Travel Start` and `Travel End` (dates, as text like the others) are on travel and on meals eaten on a trip; changing an entry's category clears whatever no longer applies, so a stale associate or destination can't be left behind. `Vehicle` and the two odometer readings are on a trip only when you filled them in; a reading is a real number, and an empty cell means no reading (not 0). What each one is for is in [docs/irs-rules.md](docs/irs-rules.md).

Dates and `Logged At`/`Edited At` are written as plain text (not Sheets' native date type) — deliberately, so the app can read its own data back byte-for-byte later regardless of your Sheets locale settings, rather than fighting Sheets' auto-formatting on every read. Amounts, miles and rates are the opposite: they are written as real numbers, never as text. Text like `1234.50` is read by Sheets in the spreadsheet's own locale, where a German or French Sheet takes the `.` for a thousands mark or the start of a date; a number means the same thing in every locale, and your Sheet shows it in its own format. Mileage amounts are rounded to the cent once per trip, and the Ledger's month totals and the year summary add up those same rounded cents, so all three always agree.

Every text field you fill in is written to the Sheet as literal text, too. Sheets reads what it's given as if it were typed, so a vendor called `7-11` would become a date, `=1+1` a formula, and `+Cafe` an error; an apostrophe in front (which Sheets doesn't store as part of the cell) makes it hold exactly what you entered.

**Don't move the first columns.** Bizlog finds each value by its column position, so before it writes to a tab, or reads one for the Ledger, it checks the header row. Add your own columns to the right and sort or filter freely — those are fine. But if a Bizlog column has been moved, renamed or deleted, nothing is written or read, and the entry's page (or the Ledger) names the column that's wrong — better a clear message than an amount quietly landing under _Notes_. Put the header back (undo in the Sheet works) and tap **Retry now**. A Sheet from an earlier Bizlog that simply lacks the newest header cells (the meal, travel, vehicle and odometer columns, say) gets them added automatically the next time Bizlog writes to it; nothing in the rows changes. If you'd already put a column of your own in the place a new one goes, the new columns are inserted ahead of yours, which move one step right with their data and formulas — nothing of yours is written over. Editing older rows that predate `Entry ID` still works, just without the extra safety check of finding the row again by its ID ([The Ledger](#the-ledger--viewing-and-editing-what-youve-already-logged)).

<a id="file-naming"></a>

### File naming

Every evidence file is named `<date> <vendor or route> [<entry id>].<ext>` — for example, `2026-09-15 Office Depot [a1b2c3d4].jpg`. An entry with several files gets a folder with that name (minus the extension) holding them as `… [a1b2c3d4] (1).pdf`, `… (2).jpg`, and so on. The bracketed code is the same one in that row's `Entry ID` column, so you can always tell which file goes with which line by eye, and so a script or a future feature could match them exactly without guessing from dates and vendor names alone.

---

## Deploying your own copy

This ships with a GitHub Actions workflow that builds and deploys to GitHub Pages automatically. The steps are in [Put Bizlog on your phone](#put-bizlog-on-your-phone): fork (or push this code to a repository of your own), add the Client ID as a secret, set Pages to **GitHub Actions**, run the workflow. They're the same for a fork and for a repository you made yourself. This section is what they leave out.

### The path your copy is served from

If your address is `https://<user>.github.io/bizlog/` (a fork, or a repository, named `bizlog`), skip this. Otherwise the build has to be told where your site lives. In **Settings → Secrets and variables → Actions → Variables**, add a repository **variable** (not a secret) named `BIZLOG_BASE`:

- `https://<user>.github.io/<repo>/` → `/<repo>/`
- `https://<user>.github.io/` (a user/org page) or a custom domain → `/`

You never edit the code for this, so pulling updates from the original never conflicts with your setup. For local runs on a non-default path, put the same line in `.env`.

A value that isn't a plain path stops the build with a message. One that is a path but the wrong one shows as a blank page after deploying (see [Troubleshooting](#troubleshooting)).

Whatever address your copy ends up at, its origin has to be in your OAuth client's **Authorized JavaScript origins** (step 6 in [Google Cloud setup](#google-cloud-setup)), and the app can't sign in until it matches exactly. `https://<user>.github.io` covers every repository under your account; a custom domain is its own entry.

### Other settings

`VITE_GOOGLE_CLIENT_ID` is the one setting that is required: the deploy stops with a message if it's missing or plainly wrong. If you set up the optional Drive picker, add `VITE_GOOGLE_API_KEY` and `VITE_GOOGLE_APP_ID` as repository secrets, the same way as the Client ID. The attachment limits are repository _variables_ (see [Customizing](#customizing)). Every setting the build reads is explained in `.env.example`.

### Hosting it somewhere else

If you'd rather build and push `dist/` by hand instead of using Actions, `pnpm build` produces a static `dist/` folder you can host anywhere that serves static files.

### Content Security Policy

The built page carries a Content Security Policy (a `<meta>` tag added at build time — GitHub Pages can't send headers; the dev server doesn't get one, since hot reload needs inline scripts). It's defined in `vite.config.js`. If you change anything it covers — a new Google API host, another script — check, on the built app (`pnpm preview`), that **sign-in**, **attaching from Drive** (if configured), **opening a PDF receipt** and **installing** still work; a blocked request shows up in the browser console as _Refused to connect/load … Content Security Policy_.

---

## Development

```bash
pnpm install
cp .env.example .env
pnpm dev               # http://localhost:5173/bizlog/
```

### Scripts

| Script                             | What it does                                                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                         | Vite dev server with hot reload. No service worker or install manifest — those are generated at build time.                                  |
| `pnpm dev:usb`                     | Same, bound to `127.0.0.1` on a fixed port — for an Android phone over USB via `adb reverse`.                                                |
| `pnpm dev:lan`                     | Same, listening on all network interfaces — for a phone on the same Wi-Fi. Layout checks only: Google sign-in can't work from a LAN address. |
| `pnpm build`                       | Production build into `dist/`, including the service worker.                                                                                 |
| `pnpm preview`                     | Serves the existing `dist/` at `http://localhost:4173/bizlog/`.                                                                              |
| `pnpm preview:usb` / `preview:lan` | Rebuild, then preview — in the same two network modes as above.                                                                              |
| `pnpm lint` / `pnpm format`        | ESLint (with `eslint-plugin-solid`) / Prettier (`format:check` verifies without writing).                                                    |
| `pnpm test`                        | Unit tests, using Node's built-in runner — no extra dependencies.                                                                            |
| `pnpm size`                        | After a build: fails if the first load (what the home screen downloads before it appears) is over its 100 KB gzipped budget.                 |
| `pnpm rules:check`                 | Lists any IRS figure in `src/lib/rules.js` not re-verified within a year (a yearly workflow runs it and opens one issue).                    |
| `pnpm check`                       | Everything CI runs, in order: lint, format check, tests, build, size. Run it before pushing.                                                 |

### Versions

`package.json` says `0.0.0` and stays that way: a version typed into a file is out of date by the next commit, and a commit can't contain its own hash. The version is the git tag. Tag a commit `v1.0.0` and that commit is 1.0.0 — there's no release commit and nothing to edit. Each build works out its own name from git (`scripts/build-id.js`) and shows it at the bottom of **Configuration**, and in the reports that **Sync & activity → Copy report** and the crash notice's **Copy details** produce, so a bug report says what it came from.

| Shown               | It's…                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `0.0.0-dev-a1b2c3d` | built before any release was tagged: commit `a1b2c3d`                                     |
| `1.0.0`             | exactly the commit tagged `v1.0.0`                                                        |
| `1.0.0+14.a1b2c3d`  | 14 commits after `v1.0.0`; commit `a1b2c3d`                                               |
| …`-dirty`           | any of these, built from files that differ from the commit (your own machine, mid-change) |
| `0.0.0-dev`         | built where git isn't available, such as from a downloaded ZIP                            |

Only tags that look like `v1.2.3` count. To release, tag the commit that is the release and push the tag; `git push --follow-tags` sends a signed or annotated tag along with the commits. If that commit was already published, run **Deploy to GitHub Pages** from the Actions tab so the site is rebuilt knowing the tag. The deploy workflow fetches the whole history for this reason: a shallow checkout has no tags to name the build from. `gh release create v1.0.0 --verify-tag --generate-notes` makes the release page, with notes drawn from the commit titles since the last one.

### Package manager and dependencies

Bizlog uses [pnpm](https://pnpm.io). `pnpm-lock.yaml` is the only lockfile, and CI installs from it (`pnpm install --frozen-lockfile`), so the dependency versions you test against are the ones that get deployed. The exact pnpm version is pinned in `package.json`; if yours differs, pnpm fetches the pinned one the first time you run it here.

Other package managers (npm, bun) should work for installing and running the individual scripts — it's plain Vite and Node — but they ignore `pnpm-lock.yaml` and resolve their own, usually newer, versions, so you'd be testing something CI doesn't. `pnpm check` also calls `pnpm`. If you use another tool anyway, please don't commit its lockfile.

To refresh dependencies, run `pnpm update --latest '!solid-js'`, then `pnpm check`. `solid-js` stays on 1.x for now: `vite-plugin-solid` doesn't support Solid 2 yet, and the production build fails with it. pnpm also holds back releases less than a day old, so the very newest version of a package can lag by a day.

### Testing on a phone while you iterate

Layout can be emulated; the camera, numeric keypad, install flow, offline behavior, and Google sign-in popup can't. The short version — [the full guide](docs/mobile-testing.md) covers setup, the PWA build loop, offline testing, remote debugging, a real-device checklist, and troubleshooting:

| I want to…                                                | Run                                                      | Open on the phone                          |
| --------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| Iterate on the UI with hot reload — sign-in, camera, sync | `pnpm dev:usb`, then `adb reverse tcp:5173 tcp:5173`     | `http://localhost:5173/bizlog/`            |
| Test install, service worker, offline                     | `pnpm preview:usb`, then `adb reverse tcp:4173 tcp:4173` | `http://localhost:4173/bizlog/`            |
| Glance at layout with no cable (no sign-in, no install)   | `pnpm dev:lan`                                           | `http://<your computer's IP>:5173/bizlog/` |
| Test on an iPhone, or without a cable, with everything    | An HTTPS tunnel — see the guide                          | Your tunnel's URL                          |

`adb reverse` makes the phone's `localhost` reach your computer over the USB cable, which is what lets an Android phone satisfy both Google's origin rules (HTTPS or `localhost` only) and the browser's secure-context requirement for service workers, with no hosting and no public URL.

---

## Architecture at a glance

| Layer          | Choice                                                                                    | Why                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| UI             | [Solid.js](https://www.solidjs.com/) + [Vite](https://vite.dev/)                          | Fine-grained reactivity, no virtual DOM — the first load is about 90 KB of gzipped JavaScript, held under 100 KB by `pnpm size` |
| Styling        | Plain CSS, custom properties                                                              | No Tailwind/CSS-in-JS build step; one file, easy to reskin (see [Customizing](#customizing))                                    |
| Auth           | [Google Identity Services](https://developers.google.com/identity/oauth2/web) token model | Pure client-side OAuth popup flow — no backend, no server ever sees your data                                                   |
| Data           | Sheets API + Drive API via plain `fetch`                                                  | No `gapi` client library, no server-side proxy                                                                                  |
| Offline queue  | IndexedDB via [idb-keyval](https://github.com/jakearchibald/idb-keyval)                   | One record per entry, not one JSON blob — concurrent writes can't clobber each other                                            |
| Installability | [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)                                      | Manifest + service worker, generated at build time                                                                              |
| Tooling        | ESLint (`eslint-plugin-solid`), Prettier, Node's built-in test runner                     | `pnpm check` runs lint, format, tests, build and the size budget — the same gate CI enforces                                    |

No TypeScript, deliberately — this is a small, single-purpose tool where plain JS with a bit of documentation is the actual sweet spot, not a compromise. No React — Solid's primitives (`createSignal`, `createStore`, `createMemo`) read closely enough to hooks that the code should still feel familiar even if that's your background.

```
src/
├─ App.jsx                  # Top-level screen switch (home / ledger / summary / catch up / configuration) and sync wiring
├─ main.jsx                 # Entry point (listens for the browser's install offer before anything is drawn)
├─ components/
│  # Screens
│  ├─ TopBar.jsx            # Business switcher and configuration/ledger/summary/back navigation
│  ├─ QuickActions.jsx      # The Add expense / Add mileage trip / Add income entry points
│  ├─ SyncStatus.jsx        # Home-screen strip: sync state, the reason if stuck, the fixing button
│  ├─ ActivityPanel.jsx     # Sync & activity: connection/session/queue state and the event log
│  ├─ RecentEntries.jsx     # The home log: filterable rows that open an entry's page
│  ├─ Ledger.jsx            # Full history: search, filter, month totals, tap-to-edit
│  ├─ Summary.jsx           # The year at a glance: totals, what's worth a second look, the PDF report and the receipts download
│  ├─ Configuration.jsx     # Business CRUD, sign-in, install, backup/restore
│  ├─ CatchUp.jsx           # The Catch up screen: bring in receipts, statements, mileage logs and repeated trips as cards, and finish them one by one
│
│  # Entry forms
│  ├─ ExpenseForm.jsx       # Expense entry form — doubles as the Ledger's edit form
│  ├─ TripForm.jsx          # Mileage entry form — doubles as the Ledger's edit form
│  ├─ IncomeForm.jsx        # Logging and editing a payment received, each field explained
│  ├─ VehicleForm.jsx       # A vehicle's Part IV details for a year, each question explained
│  ├─ TaxPaymentForm.jsx    # An estimated tax payment
│  ├─ TaxYearForm.jsx       # Last year's tax and the other figures the estimated-tax check needs
│  ├─ AssetForm.jsx         # An asset, with a live preview of what it deducts
│  ├─ HomeOfficeForm.jsx    # A year's home office, with the deduction as you fill it in
│  ├─ entry-forms.js        # Which form edits which kind of entry
│
│  # Form pieces
│  ├─ ChipGroup.jsx         # Accessible single-select chip row (category, payment method)
│  ├─ NumberField.jsx       # Ergonomic currency/numeric input — no native spinner
│  ├─ InfoHint.jsx          # The "ⓘ" popovers linking to official IRS guidance
│  ├─ FieldLabel.jsx        # Shared label+hint row for every field
│  ├─ NoReceiptReason.jsx   # "I don't have a receipt" — the reason that clears a receipt flag
│  ├─ DraftNotice.jsx       # "Picked up where you left off" on a restored form
│  ├─ SaveBar.jsx           # A form's Save button, with why it can't be pressed or what can be filled in later, and a second way on beside it
│  ├─ LateNote.jsx          # The note under a new entry's date when it's far enough back to be added later
│  ├─ DuplicateDialog.jsx   # "This looks like one you already logged": what it found, and the choice to save anyway
│
│  # Attachments
│  ├─ AttachmentTray.jsx    # Staging area: sources, previews, drag-and-drop, existing-attachment tile
│  ├─ AttachmentTile.jsx    # One recognisable file preview (picture, or a color-coded type tile)
│  ├─ AttachmentViewer.jsx  # Full-size viewer: zoomable images and PDFs, text, open-in-app fallback
│  ├─ LocalFilesViewer.jsx  # That viewer for files held on this device, read-only
│  ├─ ExistingEvidence.jsx  # An edited entry's current attachments as previews
│  ├─ EntryFiles.jsx        # The thumbnails and count under a home-screen entry
│  ├─ EntryFilesViewer.jsx  # Opens those files in the full-size viewer, from the device or from Drive
│  ├─ ReceiptBundle.jsx     # A year's receipts as ZIP files: looks first, then builds each part on a tap
│
│  # Entries
│  ├─ EntryDetail.jsx       # One entry's page: status, files, Sheet/Drive links, edit, delete
│  ├─ TypeFilter.jsx        # All / Expenses / Trips / Income toggle buttons (home list and Ledger)
│  ├─ EntryCard.jsx         # One entry as a phone shows it: a card with its picture, figure and details
│  ├─ PendingChange.jsx     # A change waiting for the Sheet: what it will do, why it hasn't, what can be done
│  ├─ ConfirmDelete.jsx     # The one "delete this entry" confirmation, worded for where the entry actually is
│
│  # Catch up
│  ├─ CatchUpInvite.jsx     # The way into Catch up from the home screen, and how many cards are left
│  ├─ StatementImport.jsx   # Choosing the business lines of a statement: columns, sign, search, what's already dealt with
│  ├─ TripImport.jsx        # Choosing the business drives of a mileage log: columns, units, search, what's already dealt with
│  ├─ RepeatTrip.jsx        # Repeat a trip: a drive made again and again, listed by date for you to tick
│  ├─ ColumnPickers.jsx     # Choosing which column of a CSV holds what, for the two imports
│  ├─ CatchUpBanner.jsx     # What a card says about where it came from and what was filled in
│  ├─ CatchUpActions.jsx    # "Remove from my list" at the end of a card's form
│  ├─ CardReceipt.jsx       # A card's receipt at the top of its form, to read from while typing
│  ├─ PairPicker.jsx        # Matching a receipt with its statement line, from either card
│  ├─ MatchDialog.jsx       # Asked at save: is this the line on your statement, or the entry with no receipt?
│
│  # Businesses and Drive
│  ├─ ModulePicker.jsx      # Which parts of Bizlog a business uses, as checkboxes
│  ├─ ModulesSheet.jsx      # Changing what a business tracks
│  ├─ BusinessName.jsx      # A business's name in the list, renamed in place — with what happens to its Drive folder and Sheet shown first
│  ├─ RemoveBusiness.jsx    # Taking a business out of Bizlog, with what happens to its Drive files said plainly
│  ├─ ShareBusiness.jsx     # Giving an accountant access to a business's Drive folder, and ending it
│  ├─ StorageNotice.jsx     # One line saying a business's Drive files need attention, with the button that fixes them
│  ├─ StorageRepair.jsx     # Restore, rebuild or relink a business's Drive files, offering only what fits what was found
│
│  # Shell and notices
│  ├─ Sheet.jsx             # Shared modal shell — bottom sheet (mobile) / centered dialog (desktop)
│  ├─ ConfirmDialog.jsx     # A confirmation in the app's own look, safe by default, in place of the browser's confirm()
│  ├─ Icon.jsx              # One stroke-icon family for the whole UI, drawn in the text colour
│  ├─ SignInLink.jsx        # "Sign in" wherever there's no button of its own: a link to Configuration
│  ├─ SignInNotices.jsx     # What stands in for the Sign in button when the build has no usable client ID, and the note after a sign-in that didn't finish
│  ├─ ClockNotice.jsx       # Says so when this device's clock is well off Google's
│  ├─ InstallApp.jsx        # The Install button: an invitation on the home screen, a card in Configuration
│  ├─ UpdateBanner.jsx      # "A new version is ready", applied when the person chooses
│  ├─ CrashNotice.jsx       # What replaces a screen that threw, and what's still safe
│  ├─ LazyScreen.jsx        # Loads a screen from its own file when first opened (retries, unlike Solid's lazy)
│  └─ Toast.jsx             # Toast notification host (persistent live region)
├─ lib/
│  # Navigation, state and settings
│  ├─ navigation.js         # Screens and open dialogs in step with browser history (pure, tested)
│  ├─ router.js             # navigation.js wired to the real history and to Solid
│  ├─ routes.js             # Screen ↔ address (pure, tested)
│  ├─ fade-out.js           # The fade a dialog plays on its way out
│  ├─ store.js              # App-wide Solid store (businesses, auth state, toasts)
│  ├─ build.js              # Which build this is, filled in when it's built (see Versions, under Development)
│  ├─ config.js             # Business list persistence (localStorage) + import/export
│  ├─ config-sync.js        # How the list of businesses is merged with the copy in Drive (pure, tested)
│  ├─ business-sync.js      # Keeps this device's businesses in step with the shared copy in Drive: when to sync, what to protect
│  ├─ business-data.js      # Everything this device keeps for one business: counting it, forgetting it, and what keeps a business from being dropped (tested)
│  ├─ locale.js             # The browser's locale for formatting; decimal/group separators
│  ├─ media.js              # Whether the screen is phone-sized, where a phone gets a different layout
│  ├─ modules.js            # What a business tracks, and what's offered because of it (pure, tested)
│  ├─ install.js            # Whether the app can be installed and how, from what the browser says (pure parts tested)
│
│  # Google
│  ├─ google-auth.js        # GIS token client — sign-in, refresh, request de-duplication
│  ├─ client-id.js          # Whether the Google client ID this build was made with is missing or plainly wrong, and the words for it (pure, tested; the deploy workflow runs it too)
│  ├─ sign-in-trouble.js    # What to say when a sign-in someone asked for ended without a token (pure, tested)
│  ├─ google-api.js         # Sheets/Drive REST calls: create, append, read, update, delete
│  ├─ retry.js              # Retry/backoff inside a request and across sync passes (pure, tested)
│  ├─ sheet-schema.js       # Header-row check before reading or writing by column; makes room for new columns (pure, tested)
│  ├─ sheet-links.js        # Links that open a business's Sheet at the right tab and row (tested)
│  ├─ row-errors.js         # What went wrong when a row to change or delete wasn't as it was left
│  ├─ record-headers.js     # The header row of each year-record tab, kept apart so the home screen doesn't load the engines
│  ├─ record-store.js       # Year records in their own tab: found by ID, never written over a change, saved once however often it's tried
│  ├─ sharing.js            # Granting and ending access to a business's Drive folder (tested)
│  ├─ drive-picker.js       # Google Drive Picker source: pick, then download as File objects
│
│  # Offline queue and sync
│  ├─ outbox.js             # IndexedDB-backed offline queue, sync + backoff logic
│  ├─ pending-edits.js      # Edits and deletes made while the Sheet couldn't be reached, kept until they can be sent (tested)
│  ├─ pending-overlay.js    # Shows an entry as it will be once its waiting change is sent (tested)
│  ├─ sync-status.js        # Turns the state of syncing into words a person can act on (pure, tested)
│  ├─ activity.js           # The running log of what the app has been doing, kept on the device
│  ├─ persist-storage.js    # Asks the browser not to clear entries waiting to send (tested)
│  ├─ drafts.js             # Half-typed entry forms kept on the device (tested)
│  ├─ backups.js            # on-device copies of entries and receipt files
│  ├─ resend.js             # which earlier entries a rebuilt Sheet gets back (pure, tested)
│  ├─ storage-health.js     # Drive checks → one diagnosis and the valid choices (pure, tested)
│  ├─ storage-repair.js     # checks, restore from trash, rebuild, relink
│  ├─ ledger-cache.js       # The last Ledger read, kept on the device so the Ledger opens offline
│  ├─ crash.js              # Wording and report for the screen shown after a bug (pure, tested)
│  ├─ clock.js              # Measures this device's clock against Google's from each response (pure, tested)
│
│  # Entries
│  ├─ entry-types.js        # The kinds of entry (expense, trip, income): tab, noun, icon, folder — one table, no "else it's a trip"
│  ├─ entry-format.js       # Row/filename formatting shared by outbox.js and ledger.js
│  ├─ completeness.js       # What an entry still lacks of the basics, and whether a form is blank (pure, tested)
│  ├─ entry-files.js        # What a home-screen entry knows about its files, in every state (tested)
│  ├─ entry-evidence.js     # An entry's files as viewer items, wherever they are: on the device or in Drive
│  ├─ evidence.js           # Uploading an entry's files (single file or folder), with resume
│  ├─ ledger.js             # Fetch/update/delete already-synced rows, with row-shift safety
│  ├─ delete-entry.js       # Where an entry stands in the Sheet, asked when a delete button is tapped (tested)
│  ├─ delete-copy.js        # What to tell someone before an entry goes, by where it actually is (pure, tested)
│  ├─ rename-business.js    # Renaming a business: what happens to its Drive folder and Sheet, and doing it with rollback (pure plan, tested)
│  ├─ duplicates.js         # Telling whether an entry about to be saved is one already logged (pure, tested)
│  ├─ known-entries.js      # Everything this device knows about a business's entries, to check a new one against (tested)
│  ├─ receipts.js           # Which expenses need a receipt, and the "no receipt, here's why" exception
│  ├─ expense-details.js    # What the IRS asks about a meal, a business gift and a trip away from home; what's still missing (pure, tested)
│  ├─ income.js             # Income kinds on Schedule C's lines, and how each counts (pure, tested)
│  ├─ categories.js         # Schedule C expense categories + payment methods
│
│  # Late entries and Catch up
│  ├─ lateness.js           # How long after its date an entry was logged, and how that's put in words (pure, tested)
│  ├─ catch-up.js           # Cards from files, statement lines, log rows and repeated drives; what's already logged; how a route was driven before (pure, tested)
│  ├─ vendor-history.js     # How a vendor or payer was logged before: filling it in, and the names to suggest (pure, tested)
│  ├─ catch-up-store.js     # The Catch up list kept on this device, each card kept as it's filled in, and the lines logged or left out (tested)
│  ├─ catch-up-cards.js     # Keeping a card as it's filled in, and making a receipt's and a line's one, or two again (tested)
│  ├─ pairing.js            # A receipt and its statement line made one card (and separated), and what a receipt looks like it belongs to (pure, tested)
│  ├─ attach-receipt.js     # Adding a receipt to an expense already logged without one, sent or not (tested)
│  ├─ statement-csv.js      # Reading a bank's CSV: delimiter, header, columns, dates, amounts, which sign is spending (pure, tested)
│  ├─ trip-csv.js           # Reading a mileage log's CSV: columns, dates, distances, kilometres (pure, tested)
│  ├─ trip-repeat.js        # The dates a regular drive falls on: weekly, every other week, monthly (pure, tested)
│
│  # Mileage and vehicles
│  ├─ mileage-rate.js       # IRS standard mileage rate table, by effective date
│  ├─ mileage-log.js        # Odometer readings, vehicles, and the year's mileage records (pure, tested)
│  ├─ vehicles.js           # The vehicle names used before, remembered on the device
│  ├─ vehicle-records.js    # Schedule C, Part IV: one row per vehicle per year, and what's still missing (pure, tested)
│  ├─ vehicle-store.js      # Reading and writing those rows, safe against a row moved or changed in the Sheet
│
│  # Year end and tax
│  ├─ summary.js            # The year-end rollup by category, month and type (pure, tested)
│  ├─ summary-pdf.js        # The year as a PDF report: a summary page, then every entry (tested)
│  ├─ receipt-bundle.js     # A year's receipts as ZIP files, named as in Drive, with an index (tested)
│  ├─ estimated-tax.js      # Estimated tax payments, the installment due dates (weekends and holidays included), and where payments stand (pure, tested)
│  ├─ tax-payment-store.js  # The Tax Payments and Tax Years tabs, through the record store
│  ├─ depreciation.js       # Depreciation, section 179, the special allowance and amortization, tested against Pub. 946's worked examples
│  ├─ macrs-tables.js       # Pub. 946's MACRS percentage tables, read out of the publication (every column sums to 100)
│  ├─ asset-records.js      # The asset register's rows and what can't be saved (pure, tested)
│  ├─ asset-store.js        # The Assets tab, through the record store
│  ├─ home-office.js        # The home office deduction, both methods (pure, tested)
│  ├─ home-office-store.js  # The Home Office tab, through the record store
│  ├─ rules.js              # The IRS thresholds and limits, each with its source and the date it was last verified
│
│  # Files and formats
│  ├─ attachments.js        # File kinds, sizes, Drive-link parsing (tested)
│  ├─ attachment-sources.js # Where files can come from — add an entry here to add a source
│  ├─ pdf.js                # Lazy-loaded PDF.js: thumbnails and page rendering
│  ├─ image.js              # Client-side photo downscale/recompress before upload
│  ├─ thumbnails.js         # The small previews an entry keeps after its files have uploaded
│  ├─ download.js           # Hands a file to the person as a browser download
│  ├─ zip.js                # A minimal ZIP writer, stored not compressed (tested)
│  ├─ format.js             # Currency/date/mileage display formatting, in the person's locale
│  ├─ money.js              # Whole-cent arithmetic shared by the Sheet, Ledger and summary (tested)
│  ├─ numeric.js            # Numeric-input sanitizing — digits and one decimal point, or comma (tested)
│  ├─ group.js              # Month grouping and running totals for the Ledger (tested)
│  └─ id.js                 # ID generation, including the short form used in filenames
└─ styles/app.css           # Design tokens and all styling, one file
```

### Tests and CI

`test/` holds unit tests for the pure logic — the cases where a mistake is silent rather than loud. The most important pin the **row builders, the header lists, and the Ledger's parsers to one column layout** (a drift among those three files would quietly shift data into the wrong column), plus the write-to-Sheets-and-read-back round trip, the evidence filename rules, the mileage-rate table's effective dates, numeric-input sanitizing, and the month totals. They were also checked the other way around: each of those bugs was deliberately re-introduced to confirm a test fails. Also covered: the retry and backoff policy (what is retried, what never is, and how long it waits), the header check, whole-cent money maths, locale formatting and decimal-comma input, drafts, the receipt exception, the PDF report's text in several locales, the statement and mileage-log readers (against export shapes from several banks and a mileage app, including the awkward cases: another delimiter, lines above the header, either sign for spending, kilometres), the Catch up list, how late an entry was logged, and the README itself (every link, every file it names, the file tree and the Sheet's columns are checked against the code).

The offline queue is tested as a whole, against an in-memory IndexedDB and a stand-in for Google (an entry going to the right tab, a failed send waiting and retrying, a lost response not adding a row twice), and so are the lazily-made tabs and the vehicle records. What isn't covered is the browser itself and real Google: offline sync in a real browser, token expiry mid-upload, and the Ledger's edit and delete path against the real API. They were exercised by hand against mocked API responses, and an end-to-end browser suite is the main gap. GitHub Actions runs `pnpm check`'s steps on every pull request and branch push (`.github/workflows/ci.yml`), on the oldest Node the app supports (24) and the one it's developed on (26), and the deploy workflow runs lint and tests before building and checks the size budget after, so a failing commit can't be published. ESLint covers the `.jsx` components as well as the `.js` files (the config names both, because an unnamed file type is silently skipped). Nothing updates dependencies automatically: run `pnpm outdated` now and then and bump them yourself, and keep an eye on the action versions in `.github/workflows/`.

The deploy workflow's first step (`scripts/check-client-id.js`) stops a build whose Google client ID secret is missing or plainly wrong, with the fix in the message; it's the same check (`src/lib/client-id.js`) the app uses to say so when it's running. Pushes to other branches build without one, since nobody signs in to those.

A separate workflow (`.github/workflows/rules-review.yml`) runs once a year, in November when the IRS publishes the next year's adjustments, and opens a single issue listing any figure in `src/lib/rules.js` not re-verified in the last twelve months. It never opens a pull request.

---

## Customizing

Everything that's likely to differ between businesses or people lives in a few small files, not scattered through the UI code:

- **Expense categories** — [`src/lib/categories.js`](src/lib/categories.js), with the Schedule C line each usually lands on. The meal and trip questions are in [`src/lib/expense-details.js`](src/lib/expense-details.js)
- **IRS thresholds and limits** — [`src/lib/rules.js`](src/lib/rules.js): the $75 receipt line, the $25 gift limit, the 1099 thresholds and the rest, each with its source and the date it was last checked. Nothing else writes a number inline, so changing one changes the code and the text people read together.
- **Mileage rate table** — [`src/lib/mileage-rate.js`](src/lib/mileage-rate.js). It's kept current by `pnpm update-mileage-rates`, which reads the IRS's published table (the IRS site can't be read from a browser, so it's done at build time), and by a scheduled workflow ([`mileage-rates.yml`](.github/workflows/mileage-rates.yml)) that runs it weekly and opens a pull request when the rates change — turn on _Allow GitHub Actions to create and approve pull requests_ in the repo's Actions settings for it. You can still add a `{ from, rate }` row by hand.
- **Colors and layout tokens** — CSS custom properties at the top of [`src/styles/app.css`](src/styles/app.css)
- **App name/icons** — `public/icons/`, `public/favicon.svg`, and the `manifest` block in [`vite.config.js`](vite.config.js)
- **Photo size/quality** — `maxDimension`/`quality` in [`src/lib/image.js`](src/lib/image.js)
- **Attachment limits** — set `VITE_MAX_FILES_PER_ENTRY` (default 10) and `VITE_MAX_FILE_MB` (default 25) in `.env` before building; for the deployed site, add them as repository _variables_ (Settings → Secrets and variables → Actions → Variables). They're baked into the bundle, so changing them means a rebuild. A blank or invalid value falls back to the default. Very large files still have to upload over one request, so raising the size limit makes slow connections slower to sync.
- **Where attachments can come from** — the list in [`src/lib/attachment-sources.js`](src/lib/attachment-sources.js). A source is either a native file input or an async `pick()` that returns `File`s; the tray renders whatever's listed, so another online drive is one entry there plus a module like [`drive-picker.js`](src/lib/drive-picker.js).

---

## Privacy and data

- Bizlog has no backend, no analytics, and no third-party services beyond Google's. The hosts the app itself calls are `sheets.googleapis.com` and `www.googleapis.com` (Sheets, Drive and your account name), plus `accounts.google.com` for sign-in (and, only if you configured the optional Drive picker, `apis.google.com` for Google's file Picker) and `googleusercontent.com` for your profile picture — the sign-in script it loads from there may fetch its own resources from other Google domains. The IRS links in the field hints are ordinary links that open only if you tap them.
- Your access token (good for about an hour) is held in memory and also saved in the browser's local storage until it expires, so a reload within that hour needn't sign in again; it's removed on sign-out and on any sign-in error. After that, sign-in is re-established on launch, silently when Google's session allows. Because that token can reach your Sheet and Drive files, the built app also carries a Content Security Policy that lets the page run only its own scripts (plus Google's sign-in and Picker scripts) and talk only to Google's API hosts.
- What you've half-typed in an entry form (and any files attached) is kept in IndexedDB on the device until you save or discard it — see [Logging entries](#logging-entries).
- The OAuth scopes requested are `drive.file` (only files this app creates, plus any you explicitly pick in the Drive picker — never the rest of your Drive) and `spreadsheets`, plus the basic `openid`, `email` and `profile` identity scopes, used only to show which Google account is signed in. Your name, email and profile-picture URL are held in memory for the session and never stored. The picture itself is fetched from Google's avatar host (`googleusercontent.com`) when you open the Configuration screen; accounts without one show initials instead.
- Business config (names + Drive/Sheet IDs) is stored in your browser's local storage. Entries waiting to sync are held in IndexedDB on your device, attachments included (photos resized on-device first). Once an entry syncs, its files are dropped from the local record; only a lightweight activity entry — no files — is kept for the home screen, capped at the 50 most recent.
- Your Catch up list (the receipts and photos you've brought in, the statement lines and mileage rows made into cards, what you've typed into them, and which lines you've logged or left out) is held in IndexedDB on the device until you save a card or remove it. The CSV files themselves are read in the browser and aren't stored or sent anywhere.
- Vehicle details (the Vehicles tab) are read when you open the Summary and kept on the device, like the Ledger, so the Summary works offline; they're dropped with their business.
- The Ledger reads your Sheet each time it's opened, and keeps the last copy on the device (IndexedDB) so it can be opened offline and checked for duplicates; it's replaced on every read and dropped with its business. Changes made offline are held on the device until they're sent.
- Your list of businesses is also stored as `bizlog-businesses.json` in your Drive's Bizlog folder (names and Drive/Sheet IDs only), and sharing a business uses Drive's permissions on its folder. Both use the existing `drive.file` scope; no new access is requested.

---

## Known limitations

- **US-specific.** The expense categories mirror IRS Schedule C, the mileage rates are the IRS standard rates, and the hints link to IRS guidance. Other tax systems would need `categories.js`, `mileage-rate.js`, and the hint text changed.
- **Editing offline has limits.** Edits and deletes of entries already in the Sheet are kept and sent later (see [The Ledger](#the-ledger--viewing-and-editing-what-youve-already-logged)), but entries logged before Entry IDs existed can only be changed online, and a waiting delete can't move the entry's files to the Drive trash until it's sent (it can't ask Drive what they are).
- **Very large histories.** The Ledger reads each tab in one request and draws only what's scrolled to. That's comfortable into the tens of thousands of rows; beyond that the single read is what you'd feel.
- **The words are English; the formats are yours.** Dates, times and numbers follow the browser's language (German `1.234,50`, a 24-hour clock, and so on), and you can type a decimal comma where your keyboard has one. The labels and messages aren't translated, and amounts stay US dollars. The PDF report uses your formats where its built-in font can draw them (Western European languages) and US formats otherwise.
- **Testing-status sign-in expires weekly.** Until the OAuth app is approved by Google, expect to sign in again about every 7 days (see [Getting your app approved by Google](#getting-your-app-approved-by-google)).
- **One Google account at a time.** Sign out in Configuration to switch accounts.
- **Not everything the IRS has a rule for.** Bizlog doesn't model actual-expense vehicle deductions (a vehicle's own depreciation limits), the standard meal allowance, cost of goods sold, or anything for employees or other entity types. The depreciation worksheet doesn't do vehicles, the section 179 income limit and its carryover, straight-line or alternative methods, or a sale's gain or loss, and applies the special depreciation allowance only to property placed in service from 2025. The profit figure is a worksheet number, not a tax calculation. [docs/irs-rules.md](docs/irs-rules.md) lists what's unsettled.
- **Catch up reads CSV files, not PDFs or bank connections.** See [what it can't do](#what-catch-up-cant-do). Mileage logs from a map's timeline or a PDF have to be entered a trip at a time, or by **Repeat a trip**.
- **Income has no attachments, and no stored totals.** Keep invoices and 1099s where you already do. What's logged is what the Summary adds up; Bizlog can't know about money it wasn't told of.
- **Vehicle details live only in the Sheet.** Unlike receipts, they aren't backed up on the device (the copy the Summary keeps there to work offline is only a cache, replaced on every read): if a Sheet is lost for good and rebuilt, the entries come back but the Vehicles tab starts empty and the details are entered again. Version history in Google Sheets can restore an earlier copy.

---

## Troubleshooting

**"Sign-in isn't set up" or "The Google client ID looks wrong".** The home screen's status strip says this, and Configuration and the Ledger say it where the Sign in button would be. The build you're running has no usable Google client ID: it is missing, or something other than the ID was put in its place (the client _secret_, an API key, the whole `VITE_GOOGLE_CLIENT_ID=…` line, quotation marks, a space), and the message says which. Nothing can sign in until it's fixed, and nothing you log meanwhile is lost: entries wait on the device. On a published copy, correct the `VITE_GOOGLE_CLIENT_ID` repository secret ([step 3](#put-bizlog-on-your-phone)) and **run the deployment again** (step 4), because the Client ID is built into the site, then reload the page or tap **Update now** if Bizlog offers it. The deploy refuses to publish in this state, so you meet it on a copy built some other way. On your computer, put the ID in `.env` and restart the dev server.

**"Sign-in didn't finish", a Google error page when I tap Sign in, or `origin_mismatch`.** After a tap on Sign in, Google's window closed without signing you in, and Bizlog says so under the button. If you closed it yourself, tap again. If Google showed an error page, its code says what is off: `origin_mismatch` means the page's address isn't in the OAuth client's Authorized JavaScript origins; `invalid_client` means Google has no client with the ID in this build (the ID of another project, or a client that was deleted), so copy it again from **Clients** in Google Cloud Console; `access_denied` or "This app is blocked" is the next entry. Bizlog can tell that an ID is plainly wrong, as above, but only Google can tell that a well-formed one isn't real, which is why this one shows up only when you try. For `origin_mismatch`, check that the page's exact origin — scheme, host, **and port** — is in the OAuth client's Authorized JavaScript origins list in Google Cloud Console (`http://localhost:5173` and `http://localhost:4173` are different origins, and neither is covered by plain `http://localhost`). Google rejects raw IP addresses and non-HTTPS origins other than localhost, so sign-in can't work from a LAN address like `http://192.168.1.20:5173`. The Authorized redirect URIs field is unrelated to any of this — Bizlog never uses it (see [Google Cloud setup](#google-cloud-setup)) — so leaving it empty is correct.

**"This app is blocked" instead of the expected warning screen.** Your Google account isn't in the Test users list yet — add it under OAuth consent screen → Audience → Test users.

**The "Deploy to GitHub Pages" run is red.** Open the run and see which step failed. If it's **Check the Google client ID**, the `VITE_GOOGLE_CLIENT_ID` secret is missing or isn't a Client ID; the run's message says which and what to do ([step 3](#put-bizlog-on-your-phone)), and then you run it again. If it's the last one (**deploy**), Pages isn't switched to **GitHub Actions** yet: do **Settings → Pages → Source → GitHub Actions** (step 3 of [Put Bizlog on your phone](#put-bizlog-on-your-phone)) and run it again. If **lint** or **test** failed, the deploy stopped there on purpose, since it only publishes code that passes them. A fork nobody has edited should pass; if you changed something in yours, undo it or sync the fork back to the original ([Keeping your copy up to date](#keeping-your-copy-up-to-date)), and if you didn't, open an issue with a link to the run.

**Blank page after deploying to GitHub Pages.** Almost always a base-path mismatch — the `BIZLOG_BASE` variable doesn't match your site's address; see [The path your copy is served from](#the-path-your-copy-is-served-from).

**An entry won't sync.** Look at the status strip at the top of the home screen — it names the reason. **Google session expired / Not signed in**: tap **Sign in**. **Offline**: nothing to do; it sends when you're back online. **Failed**: tap the entry to see the full error and the step it failed on (also in the activity log, behind the strip), then **Retry now**. Usually the cause is an expired sign-in; a deleted Drive folder or Sheet is caught and offered a fix (see [If something happens to your Drive files](#if-something-happens-to-your-drive-files)). If you're asking someone for help, **Copy report** in the activity panel gives them everything they'd need.

**"The Expenses tab's columns don't match what Bizlog expects."** A header in the Sheet's first row isn't where Bizlog needs it (a column was moved, renamed or deleted), so it has stopped reading and writing that tab rather than put data in the wrong place. The message names the first column that's off. Put the header row back (Ctrl/Cmd+Z in the Sheet if you just moved something) and tap **Retry now**; entries waiting meanwhile are safe on the device. Columns you've added to the _right_ of Bizlog's are fine.

**An entry keeps showing "Failed" and trying again.** That's the automatic retry. A failed entry is tried again after 30 seconds, then 1, 2, 4, 8 and 15 minutes (and every 15 minutes after that) for anything that can clear by itself — no signal, Google busy or slow. A request Google rejects outright (something a person has to fix) is tried five times and then waits for **Retry now**. Throttled requests are also retried within a moment, honouring the delay Google asks for. Tapping **Retry now** always goes straight away.

**"A new version of Bizlog is ready."** Shown at the top after a new version has been downloaded in the background. It isn't swapped in under you; tap **Update now** when it suits (anything half-typed is kept and comes back), or it takes over the next time the app is closed and opened again. [How the app finds new versions](#keeping-your-copy-up-to-date).

**You synced your fork, but no "new version" banner.** The app only sees what your copy has published, so first check that the **Deploy to GitHub Pages** run after the sync is green; a red run, or none, means nothing new went out (the entry above about a red run has the usual causes). Once it's green, open the app with a connection: it looks whenever it's opened or comes back to the front, and every hour while it stays open; the download takes a few seconds, and then the banner appears. If a banner came earlier and you let it be, the app may already have switched when you reopened it, with nothing more to show; the build code at the bottom of **Configuration** says which version you're on.

**"This entry was changed in the Sheet after it was opened here" (or "…is no longer in your Sheet") when saving an edit or a delete.** Someone — possibly you, in another tab — edited or deleted that row directly in the Sheet while the form was open, so Bizlog refused to write over it. Nothing was overwritten; close the form, open the entry again to see its current version, and redo the change. Sorting, filtering or inserting rows doesn't cause this by itself: Bizlog finds the row again by its Entry ID (see [The Ledger](#the-ledger--viewing-and-editing-what-youve-already-logged)).

**No Install button, or no "Add to Home Screen" on iOS.** The button appears only when the browser says the app can be installed, which Chrome, Edge, Samsung Internet and other Chromium browsers do, and Safari and Firefox never do; Configuration shows where your browser keeps its own command, and the browser's menu always works. Installing needs the built app, served over HTTPS (or `localhost`): your published address, or `pnpm preview`. The dev server (`pnpm dev`) never offers it, since it doesn't generate the install manifest or the service worker at all.

---

## License

[ISC](LICENSE)
