# Boss Fight

[![Tests](https://github.com/Shinzuii/productivity-app/actions/workflows/test.yml/badge.svg)](https://github.com/Shinzuii/productivity-app/actions/workflows/test.yml)

A to-do app where every deadline is a boss. A task's estimate is its HP, focused work deals damage, and the goal is to defeat it before it's due.

Built with plain HTML, CSS and JavaScript (no framework or web build step), packaged for Android with [Capacitor](https://capacitorjs.com).

**[Open the web app](https://shinzuii.github.io/productivity-app/)** · **[Download the Android APK](https://github.com/Shinzuii/productivity-app/releases/download/v1.2.0/Boss.Fight.apk)** · [Release notes](https://github.com/Shinzuii/productivity-app/releases/tag/v1.2.0) · [Patch notes](PATCH_NOTES.md)

> The APK is a test-signed debug build, not a Google Play release. If it won't install over an older version, export a backup, uninstall, install, then import.

| Arena | Focus session | Trophy Room |
| --- | --- | --- |
| ![Arena with a boss card](screenshots/arena.png) | ![A focus session in progress](screenshots/focus.png) | ![Trophy Room with the last 7 days](screenshots/trophies.png) |

<details>
<summary>Desktop layout</summary>

![Arena on a desktop screen](screenshots/desktop.png)

</details>

## Features

- **Bosses:** HP equals estimated minutes, with live countdowns, subtasks, subjects and weekly repeats. Warns when a boss is in danger or overdue.
- **Focus timer:** 25-minute sessions, a 5-minute "First strike" to get started, and breaks. One focused minute deals 1 damage. All lengths are configurable.
- **Planning:** a daily plan, plus estimate learning after 3 fully timed victories.
- **Progress:** XP, levels, streaks, achievements, weekly stats, a Trophy Room and unlockable themes.
- **Data:** works without an account, with JSON backup and optional GitHub sign-in to sync across devices.
- **Alerts:** sounds, notifications and reminders 1 day and 1 hour before a deadline.
- **Android:** background notifications with timer controls and a "Next boss" home screen widget. Battery saver settings can delay notifications.

## Quick start

```bash
git clone https://github.com/Shinzuii/productivity-app.git
cd productivity-app
```

Open `index.html` in a modern browser. Offline support and installation need the app to be served over HTTPS.

## Development

Requires Node.js 22 or later.

```bash
npm ci
npx playwright install chromium
npm test
```

Browser tests cover core rules, features, sync, merge conflicts and Android behaviour (with Capacitor plugins faked). They run in GitHub Actions on pull requests and pushes to `main`.

### Android

Building locally also needs JDK 21 and Android Studio.

```bash
npm ci
npm run sync          # copy web files into the Android project
npx cap open android
```

Run `npm run sync` after changing web files. Add any new web file to `scripts/copy-web.js` and, for offline use, to `sw.js`.

CI also builds a debug APK (`boss-fight-apk` artifact) on pushes to `main`, except for changes limited to docs, screenshots or Supabase files.

## Project structure

| Path | Responsibility |
| --- | --- |
| `index.html`, `style.css` | Markup, themes and layout |
| `storage.js` | Constants, persistence and damaged-data recovery |
| `game.js` | Game rules, timer and reminders |
| `progress.js` | XP, streaks, tiers, estimate learning and daily plan |
| `extras.js` | Subtasks, repeats, subjects, stats, achievements and themes |
| `render.js`, `app.js` | Rendering, events and startup |
| `alerts.js` | Sound and browser notifications |
| `config.js`, `cloud.js` | Supabase settings, sign-in and sync |
| `native.js`, `android/` | Android integration |
| `sw.js`, `manifest.webmanifest` | Offline support and installation |
| `supabase/` | Database schema, access rules and account deletion |
| `tests/` | Browser test suites |

Tunable defaults and limits are constants in `storage.js`, `game.js`, `progress.js` and `extras.js`.

## Design notes

- **Timer:** elapsed time is computed from stored timestamps, so it survives refreshes and background throttling.
- **Storage:** data lives in `localStorage` under `bossfight.v1`; clearing site data erases it. If saved data is damaged, the app tries to keep a copy that can be restored from Settings.
- **Sync:** changes are merged against the last synced version. Focus time added to the same boss on two devices is combined; other conflicting fields keep the local value.

## Self-hosting

### Web

In **Settings → Pages**, deploy from the `main` branch, `/ (root)` folder.

### Accounts and sync (optional)

1. Create a [Supabase](https://supabase.com/dashboard) project and run [`supabase/schema.sql`](supabase/schema.sql) in the SQL Editor. For in-app account deletion, also run [`supabase/delete_account.sql`](supabase/delete_account.sql).
2. Create a GitHub OAuth app (**Settings → Developer settings → OAuth Apps**):
   - Homepage URL: your GitHub Pages address
   - Callback URL: `https://<project-ref>.supabase.co/auth/v1/callback`
3. In Supabase, enable **Authentication → Sign In / Providers → GitHub** with the Client ID and Client Secret.
4. Under **Authentication → URL Configuration**, set the Site URL to your Pages address, and add these redirect URLs:
   - your Pages address
   - `io.github.shinzuii.bossfight://auth` (Android)
5. Put the project URL and **publishable** key in `config.js`.

> **Never commit** the GitHub Client Secret or a Supabase secret or service role key.

## Limitations

- The running timer and break are not synced between devices.
- Web alerts only work while the page is open.
- The test-signed APK cannot be published to Google Play.

## Privacy

See the [privacy note](privacy.html).
