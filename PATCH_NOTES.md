# Boss Fight patch notes

## 1.3.0 (interface update and fixes)

A visual polish pass with two bug fixes. Your colors, pixel style and unlocked
themes are unchanged, and saves, sync and settings keep working as before.

### Interface

- **Arena summary:** a small strip above the plan shows how many bosses are in
  the arena, how many are due today and how many are at risk.
- **Boss cards:** the active card now gets an accent outline and shadow, the
  portrait has a pixel drop shadow, the "timer is running elsewhere" note is
  easier to spot and the parts list has a clearer divider.
- **Forms and settings:** inputs and selects highlight in the accent color when
  focused, quick-pick chips are calmer, headings match the theme, and Settings
  cards use two columns on wider screens.
- **Empty state and dialogs:** the empty arena and trophy room now sit in
  framed boxes, dialogs have a deeper pixel shadow, and the toast fades in.
- **Readability:** the header, progress bar, weekly chart, trophy details,
  achievement list and disabled buttons all have cleaner spacing and contrast.
- **Accessibility:** the tabs now point at their panels with `aria-controls`,
  and button/card transitions are turned off when reduced motion is requested.

### Fixed

- **Undo after deleting a boss you were focusing lost the timer.** The timer
  is now brought back paused at the moment you deleted the boss, so you can
  resume it and keep the time already earned.
- **Damaged backups could load an impossible timer.** A saved timer with a
  zero or negative length, or negative counted time, is now rejected instead
  of being restored.

### Also changed

- Version 1.3.0 (Android versionCode 5, versionName 1.3.0). The offline cache
  is now `bossfight-v12`.
- README download and release links point to 1.3.0.
- Tests in `tests/features.test.js` cover the arena summary and undo with a
  running timer.

## 1.2.0 (interface update)

A tidier layout. Colors, font, pixel style and the unlockable themes are the
same, and so are your data, sync and settings.

- **Tabs** now sit in one evenly spaced row, including on narrow phones.
- **Header** has a smaller tagline.
- **Arena** heading and **+ New boss** now come first, with Today's plan below
  them in a slimmer bar.
- **Boss cards** have a framed portrait, a smaller countdown beside the HP and
  slightly tighter spacing.
- **Focus timer** text scales with the screen so it fits on phones.
- **Damage numbers** now float up from the boss portrait instead of covering
  the timer.
- **Last 7 days** shows a track for every day, including days with no focus,
  and lines up the times on the right.
- Version 1.2.0 (Android versionCode 4, versionName 1.2.0). The offline cache
  is now `bossfight-v11`.
- README: new screenshots, the download link now points to the 1.1.1 APK
  release, and the test list includes the merge suite.

## 1.1.1 (test fix)

A fix for the test suite only. The app itself works the same as 1.1.0.

- **Fixed a failing test in the automatic checks.** The 1.1.0 test
  "import replaced the data" looked at the saved data the moment a backup
  file was chosen, but importing a file finishes a moment later. On a fast
  computer that did not matter, but on the slower GitHub Actions machine the
  check ran too early and failed. The test now waits for the import to finish.
  It also makes file reading slow on purpose, so this mistake cannot hide on
  fast machines again. The test also now uses its own temporary file, so
  several test runs at the same time can no longer overwrite each other's file.
- Version 1.1.1 (Android versionCode 3, versionName 1.1.1). The offline cache
  is now `bossfight-v10`.
- No change to your data, sync or settings, so there is nothing to do when
  updating from 1.1.0.

## 1.1.0 (bug fixes)

A bug-fix release. No new screens and no change to your data format, so
existing saves, backups and cloud data keep working.

## Fixed

- **Weekly repeat made two copies after syncing.** Defeating the same
  repeating boss on two devices before they synced gave each device its own
  next-week copy, so you ended up with two. The copy now gets its id from its
  parent boss (`b_x` becomes `b_x+1`, then `b_x+2`), so both devices make the
  same copy and sync merges them into one.
- **Focus time was lost when two devices worked on the same boss.** XP added
  up but the boss's HP only counted the larger side. Sync now adds the focus
  each device gained since the last sync, for the right phase and for
  "focus today", and never goes past the phase estimate.
- **The "backup copy" of damaged data could not be restored.** Settings now
  shows **Restore saved copy** whenever the app has kept one. The app also
  keeps your previous data this way when you import a backup, so an import
  can be undone.
- **Old offline caches were never deleted.** The service worker now removes
  the saved files of older versions when a new one takes over.
- **Android backup could copy your sign-in.** `allowBackup` is now `false`, so
  the sign-in tokens stored in the app are not included in device backups.
  Your bosses are unaffected: use Export backup or cloud sync to move them.

## Also changed

- Version 1.1.0 (Android versionCode 2, versionName 1.1).
- README updated for restore and the new sync rule.
- New test file `tests/merge.test.js` (13 checks) covers all of the above;
  it runs as part of `npm test`.

## Upgrading

- Web: publish the files as usual. The new service worker (`bossfight-v9`)
  clears the old cache on its own.
- Android: build a new APK (`npm run sync`, then the Gradle build). Because
  backup is now off, data is not restored by Android's backup after a
  reinstall. Export a backup first if you reinstall.
- Two devices on different versions can still sync. The older version merges
  with its old "keep the larger" rule until it is updated.

## Not changed

- The hours field in Settings still rounds 25.5 minutes to 26.
