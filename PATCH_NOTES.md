# Boss Fight 1.1.0 patch notes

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
