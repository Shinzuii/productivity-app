# ⚔️ Boss Fight

A to-do web app where every task with a deadline is a boss. Focus on the task to deal damage, and defeat the boss before time runs out.

Built with plain HTML, CSS and JavaScript. No frameworks, libraries or build step.

## Download

**[Boss Fight 1.0.0](https://github.com/Shinzuii/productivity-app/releases/tag/v1.0.0)** is the first release.

- **Website:** https://shinzuii.github.io/productivity-app/ (install it from your browser's menu)
- **Android:** [Boss.Fight.apk](https://github.com/Shinzuii/productivity-app/releases/download/v1.0.0/Boss.Fight.apk), then open it on your phone. You may need to allow installs from this source. The APK uses a test signing key, so it isn't for the Play Store.

See the [release notes](https://github.com/Shinzuii/productivity-app/releases/tag/v1.0.0) for what's included.

## Features

- **Summon a boss** with a task name, estimated hours and a deadline. Quick picks fill in common values.
- **HP and countdown:** max HP is the estimate in minutes, and each card counts down to its deadline.
- **Focus timer:** 25 minutes, with pause and stop. Each full focused minute deals 1 damage. Only one timer runs at a time.
- **First strike:** a 5-minute session to make starting easier.
- **Phase 2:** at 0 HP the app asks if the task is really done. If not, add more hours as new HP.
- **Finish early** when a task is done before its HP runs out.
- **Warnings:** a card shows *Danger* when the work left is more than 4 focus hours per day remaining, and *Overdue* after the deadline.
- **Trophy room:** estimated time, focused time and date defeated for each finished boss.
- **Edit and delete**, with a confirmation before deleting.
- **Alerts:** a sound and an optional notification when a session or break ends.
- **Breaks:** a 5-minute break is offered after each full focus session.
- **Trophy management:** send a boss back to the arena or delete its trophy.
- **Progress:** XP and levels (1 focused minute = 1 XP), daily streaks and boss tiers.
- **Today's plan:** spreads the remaining work over the days before each deadline.
- **Estimate learning:** after 3 fully timed victories, shows how your tasks compare with your guesses.
- **Backup:** export and import your data as a JSON file.
- **Offline and installable** when served over HTTPS.
- **Deadline reminders** 1 day and 1 hour before.
- **Your own timer lengths**, and **undo** after deleting.
- **Subtasks**, **weekly repeating** tasks and **subject** filters.
- **Weekly stats**, achievements, and themes unlocked by level.
- **Android extras:** Pause/Stop buttons in the notification and a "Next boss" home screen widget.
- **Optional accounts:** sign in with GitHub to sync between devices (needs the setup below).

## Run it

1. Clone the repository:
   ```bash
   git clone https://github.com/Shinzuii/productivity-app.git
   ```
2. Open `index.html` in a modern browser.

No installation or server is needed. Offline support and installing need the app to be served over HTTPS.

## Publish with GitHub Pages

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select `main` and `/ (root)`, then press **Save**.

After a few minutes the app is at https://shinzuii.github.io/productivity-app/. Data saved there is separate from data saved when opening the file directly, so use export and import to move it.

## Set up accounts and sync (optional)

1. Turn on GitHub Pages (above).
2. Create a project at [supabase.com](https://supabase.com/dashboard).
3. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql).
4. On GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**.
   - Homepage URL: `https://shinzuii.github.io/productivity-app/`
   - Authorization callback URL: `https://YOUR-REF.supabase.co/auth/v1/callback`
5. In Supabase, open **Authentication → Sign In / Providers → GitHub**, enable it, and paste the Client ID and Client Secret.
6. In **Authentication → URL Configuration**, set the Site URL and add a redirect URL, both `https://shinzuii.github.io/productivity-app/`.
7. Put the project URL and **publishable** key in `config.js`, then push.

The Client Secret belongs only in the Supabase dashboard. Never commit it or a secret key.

The running timer and break stay on each device. Bosses, trophies, XP and settings sync.

## Android app

The Android app is built with [Capacitor](https://capacitorjs.com). It carries its own copy of the web files and adds alerts that arrive when the app is closed. The website still needs no build step.

### Get the APK

1. Open the repository's **Actions** tab and the latest **Build Android APK** run.
2. Download **boss-fight-apk** under **Artifacts**, then unzip it.
3. Copy `app-debug.apk` to your phone, open it and allow the installation.

This is a test build, not a Google Play release. If a newer APK will not install over the old one, uninstall first (sync or export your data before that).

### Sign-in in the app

In Supabase, open **Authentication → URL Configuration** and add this to **Redirect URLs**:

```
io.github.shinzuii.bossfight://auth
```

### Build it yourself

Needs Node.js 22+, JDK 21 and Android Studio.

```bash
npm ci
npm run sync        # copy web files into the Android project
npx cap open android
```

After changing web files, run `npm run sync` again. Add any new web file to the list in `scripts/copy-web.js`.

To enable **Delete account**, also run [`supabase/delete_account.sql`](supabase/delete_account.sql) once. See [the privacy note](privacy.html).

## Tests

```bash
npm ci
npx playwright install chromium
npm test
```

## How to play

1. Add a boss. If you already have one, press **+ New boss** first.
2. Press **First strike** or **Start focus**.
3. Work on the task while the timer runs.
4. When HP reaches 0, confirm the task is done to move the boss to the trophy room.

The timer keeps counting if you close the page, up to the end of the current session. Press **Pause** if you step away.

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, forms, card template and dialogs |
| `style.css` | Retro theme, responsive layout and animations |
| `app.js` | Events and startup |
| `progress.js` | XP, streaks, tiers, estimate learning and daily plan |
| `alerts.js` | Sound and notifications |
| `config.js`, `cloud.js` | Supabase settings, GitHub sign-in and sync |
| `supabase/schema.sql` | Database table and access rules |
| `storage.js`, `game.js`, `render.js` | Saving, game rules and timer, drawing the page |
| `extras.js` | Subtasks, repeats, stats, achievements, themes |
| `tests/` | Browser tests |
| `native.js` | Android-only notifications, sign-in return and backup sharing |
| `android/`, `capacitor.config.json`, `scripts/`, `package.json` | Android app |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Offline support and installing |

## Settings

Timer lengths are in the app's Settings. Other constants are at the top of `storage.js` (`XP_PER_LEVEL`, `STREAK_MINUTES` and `MIN_TROPHIES_TO_LEARN` are in `progress.js`):

| Constant | Default | Meaning |
| --- | --- | --- |
| `FOCUS_HOURS_PER_DAY` | `4` | Focus hours per day used for the danger warning |
| `FOCUS_MINUTES` | `25` | Length of a focus session |
| `STRIKE_MINUTES` | `5` | Length of a first strike |
| `BREAK_MINUTES` | `5` | Length of a break |
| `MAX_HOURS` | `1000` | Largest estimate you can enter |

## How it works

- **Timer:** it stores timestamps instead of counting ticks, so it stays accurate in background tabs and survives a refresh.
- **Saving:** data is kept in your browser's `localStorage` under `bossfight.v1`. Without accounts it does not sync between devices, and clearing site data erases it.
- **Damaged data:** the app shows a warning instead of crashing, and attempts to save a backup under `bossfight.backup`.

## Limitations

- If two devices time the same boss before syncing, the larger amount of focus is kept for that boss, not the sum.
- On the website, alerts only work while it is open. The Android app also alerts when closed, though battery saver settings can delay it.
