# Boss Fight

[![Tests](https://github.com/Shinzuii/productivity-app/actions/workflows/test.yml/badge.svg)](https://github.com/Shinzuii/productivity-app/actions/workflows/test.yml)

Boss Fight is a to-do app where every task with a deadline is a boss. Work on the task to deal damage, and defeat the boss before the deadline.

It is written in plain HTML, CSS and JavaScript, with no framework, library or build step for the web version. An Android app is built from the same files with [Capacitor](https://capacitorjs.com).

| Arena | Focus session | Trophy Room |
| --- | --- | --- |
| ![Arena with a boss card](screenshots/arena.png) | ![A focus session in progress](screenshots/focus.png) | ![Trophy Room with the last 7 days](screenshots/trophies.png) |

On wider screens the bosses sit in two columns:

![Arena on a desktop screen](screenshots/desktop.png)

## Download

- **Website:** https://shinzuii.github.io/productivity-app/ (install it from your browser's menu)
- **Android:** [Boss Fight 1.1.1 APK](https://github.com/Shinzuii/productivity-app/releases/download/v1.1.1/Boss.Fight.apk). Open the file on your phone and allow installs from this source. This build uses a test signing key and is not a Google Play release.

The website runs version 1.2.0. For a 1.2.0 Android build, [install it from GitHub Actions](#install-a-build). The screenshots above show 1.2.0.

See the [patch notes](PATCH_NOTES.md) and the [v1.1.1 release](https://github.com/Shinzuii/productivity-app/releases/tag/v1.1.1).

## Features

**Bosses and HP**

- Add a boss with a name, estimated hours and deadline. Quick estimates and deadlines fill in common values.
- Max HP equals the estimate in minutes. Each card shows remaining HP and a live countdown.
- At 0 HP the app asks whether the task is really done. If it is not, add more hours as new HP.
- Finish early at any time.
- Cards show a **DANGER** warning when the work left is more than 4 focus hours per day until the deadline, and **OVERDUE** after the deadline. Both use text and border styling, not only color.
- Subtasks, weekly repeating bosses, and subject tags with filters.
- Edit or delete a boss. Deleting asks for confirmation and can be undone for 10 seconds.

**Focus timer**

- 25-minute focus sessions with pause and stop. Each full focused minute deals 1 damage. Only one timer runs at a time.
- A 5-minute **First strike** makes starting easier.
- A 5-minute break is offered after each full focus session.
- The timer uses timestamps, so it stays accurate in background tabs and survives a page refresh.

**Progress**

- Trophy room: each defeated boss with its estimate, focused time and date.
- Trophies can be sent back to the arena or deleted. Deleting a trophy keeps your XP.
- XP and levels (1 focused minute = 1 XP), daily streaks, boss tiers, weekly stats and achievements.
- Themes unlocked by level.
- Today's plan spreads the remaining work across the days before each deadline.
- Estimate learning: after 3 timed victories, shows how your estimates compare with your actual focus time.

**Alerts and settings**

- Sound and optional browser notifications when a session or break ends.
- Deadline reminders 1 day and 1 hour before.
- Custom session, first strike and break lengths.
- Export and import your data as a JSON backup.
- Offline support and installation when served over HTTPS.

**Optional accounts and sync**

- Sign in with GitHub to sync bosses, trophies, XP and settings between devices. See [Set up accounts and sync](#set-up-accounts-and-sync-optional).
- The running timer and break stay on each device.

**Android only**

- Notifications keep working when the app is closed, though battery saver settings can delay them.
- The notification has Pause/Resume and Stop buttons.
- A "Next boss" home screen widget shows your nearest deadline.

## Run it locally

1. Clone the repository:
   ```bash
   git clone https://github.com/Shinzuii/productivity-app.git
   cd productivity-app
   ```
2. Open `index.html` in a modern browser.

No installation or server is needed. Offline support, installation and the service worker require the app to be served over HTTPS, so test those on the published site or a local HTTPS server.

## Publish with GitHub Pages

1. Open **Settings → Pages** in the repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select `main` and the `/ (root)` folder, then save.

The app is then available at `https://<user>.github.io/<repository>/`. Browsers keep data separately for each address, so use export and import to move data between the file and the published site.

## Set up accounts and sync (optional)

The app works without an account. Sync needs a Supabase project and a GitHub OAuth app.

1. Turn on GitHub Pages (above).
2. Create a project at [supabase.com](https://supabase.com/dashboard).
3. In the Supabase **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql).
4. On GitHub, go to **Settings → Developer settings → OAuth Apps → New OAuth App**:
   - Homepage URL: `https://<user>.github.io/<repository>/`
   - Authorization callback URL: `https://<project-ref>.supabase.co/auth/v1/callback`
5. In Supabase, go to **Authentication → Sign In / Providers → GitHub**, enable it, and paste the GitHub Client ID and Client Secret.
6. In **Authentication → URL Configuration**, set the Site URL and add the same GitHub Pages address as a redirect URL.
7. Put the Supabase project URL and the **publishable** key in `config.js`, then commit and push.

The GitHub Client Secret belongs only in the Supabase dashboard. Never commit a secret key, a service role key or a client secret to this repository.

To enable **Delete account** in Settings, also run [`supabase/delete_account.sql`](supabase/delete_account.sql) once. See the [privacy note](privacy.html).

## Android app

### Install a build

Each push to `main` builds a debug APK in GitHub Actions:

1. Open the **Actions** tab and the latest **Build Android APK** run.
2. Download **boss-fight-apk** from the **Artifacts** section and unzip it.
3. Copy `app-debug.apk` to your phone, open it, and allow the installation.

If a new APK will not install over an old one, export your data first, then uninstall the old app.

### Sign-in in the app

Add this URL to **Authentication → URL Configuration → Redirect URLs** in Supabase, so GitHub sign-in returns to the app:

```
io.github.shinzuii.bossfight://auth
```

### Build it yourself

Requirements: Node.js 22 or later, JDK 21, and Android Studio.

```bash
npm ci
npm run sync          # copy the web files into the Android project
npx cap open android
```

Run `npm run sync` again after every change to the web files. New web files must also be added to the list in `scripts/copy-web.js`.

## Tests

```bash
npm ci
npx playwright install chromium
npm test
```

`npm test` runs six browser suites: core rules, features, extras, sync, native (Android behaviour, with the Capacitor plugins faked) and merge (sync conflicts and restoring a saved copy). GitHub Actions runs the same command on every push to `main` and on every pull request.

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure, forms, card template and dialogs |
| `style.css` | Theme, responsive layout and animations |
| `storage.js` | Constants, loading and saving, damaged-data recovery |
| `game.js` | Game rules, timer and deadline reminders |
| `progress.js` | XP, levels, streaks, tiers, estimate learning and daily plan |
| `extras.js` | Subtasks, repeats, subjects, weekly stats, achievements and themes |
| `render.js` | Drawing the page and the home screen widget data |
| `app.js` | Event handling and startup |
| `alerts.js` | Sound and browser notifications |
| `config.js`, `cloud.js` | Supabase settings, GitHub sign-in and sync |
| `native.js` | Android-only features: notifications, sign-in return, sharing and widget |
| `sw.js`, `manifest.webmanifest` | Offline support and installation |
| `privacy.html` | Privacy note |
| `supabase/` | Database table, access rules and account deletion function |
| `tests/` | Browser test suites |
| `scripts/copy-web.js` | Copies the web files into the Android project |
| `android/`, `capacitor.config.json` | Android project and Capacitor settings |

## Tuning

Timer lengths are changed in the app's Settings. The values below are defaults or limits in the code:

| Constant | File | Default | Meaning |
| --- | --- | --- | --- |
| `FOCUS_MINUTES` | `storage.js` | `25` | Default focus session length |
| `STRIKE_MINUTES` | `storage.js` | `5` | Default first strike length |
| `BREAK_MINUTES` | `storage.js` | `5` | Default break length |
| `MAX_LENGTH_MINUTES` | `storage.js` | `180` | Longest allowed session or break |
| `FOCUS_HOURS_PER_DAY` | `storage.js` | `4` | Focus hours per day used for the DANGER warning |
| `MAX_HOURS` | `storage.js` | `1000` | Largest estimate you can enter |
| `MAX_PARTS` | `extras.js` | `30` | Most subtasks per boss |
| `XP_PER_LEVEL` | `progress.js` | `100` | XP needed per level |
| `STREAK_MINUTES` | `progress.js` | `5` | Focus minutes needed for a day to count toward a streak |
| `MIN_TROPHIES_TO_LEARN` | `progress.js` | `3` | Victories needed before estimate learning appears |
| `REMINDER_HOURS` | `game.js` | `[24, 1]` | Deadline reminders, in hours before the deadline |

## How it works

- **Timer:** the app stores start times and computes elapsed time, so it does not depend on counting ticks.
- **Storage:** data is kept in the browser's `localStorage` under `bossfight.v1`. Clearing site data erases it.
- **Damaged data:** if saved data cannot be read, the app shows a warning and starts fresh. It first tries to keep a copy under `bossfight.backup`, and Settings then shows **Restore saved copy** to bring it back. Importing a backup keeps your previous data there the same way.
- **Sync:** the app merges changes from each device against the last synced version. Bosses edited on only one device keep that edit. If both devices change the same boss, the focus time each device gained is added together, and other conflicting fields keep this device's value. A weekly repeat defeated on two devices makes one next-week copy, not two.

## Limitations

- Sync covers bosses, trophies, XP and settings. The running timer and break are not synced.
- Website alerts only work while the page is open.
- The Android APK in the releases is signed with a test key, so it cannot be used for Google Play.
