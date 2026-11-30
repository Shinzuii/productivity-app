'use strict';
/* =========================================================
   NATIVE: extra behaviour for the Android app (Capacitor).
   In a normal browser isNativeApp() is false and nothing
   here runs. Plugins are reached through window.Capacitor,
   so no bundler or import is needed.
   ========================================================= */
const APP_RETURN_ADDRESS = 'io.github.shinzuii.bossfight://auth';
const ALARM_ID = 1;

const isNativeApp = () => Boolean(window.Capacitor?.isNativePlatform?.());
const plugin = (name) => window.Capacitor.Plugins[name];

let nativeAlertsAllowed = false;
let alarmKey;                          // what is scheduled right now
let alarmQueue = Promise.resolve();    // runs alarm changes one at a time

// Android delivers this notification even if the app is closed or the
// screen is off. at = null means "nothing to wait for".
function setNativeAlarm(at, title, body) {
  if (!isNativeApp()) return;
  const quiet = !state.settings.sound;
  const key = at === null ? 'none' : `${Math.round(at / 1000)} ${quiet} ${title}`;
  if (key === alarmKey) return;
  alarmKey = key;
  alarmQueue = alarmQueue.then(async () => {
    const notifications = plugin('LocalNotifications');
    await notifications.cancel({ notifications: [{ id: ALARM_ID }] });
    if (at === null) return;
    let permission = await notifications.checkPermissions();
    if (permission.display.startsWith('prompt')) permission = await notifications.requestPermissions();
    nativeAlertsAllowed = permission.display === 'granted';
    if (!nativeAlertsAllowed) return;
    await notifications.schedule({
      notifications: [{
        id: ALARM_ID,
        title,
        body,
        channelId: quiet ? 'timers-quiet' : 'timers',
        schedule: { at: new Date(at), allowWhileIdle: true },
      }],
    });
  }).catch(() => { alarmKey = undefined; });
}

async function renderNativeAlertStatus() {
  const permission = await plugin('LocalNotifications').checkPermissions();
  nativeAlertsAllowed = permission.display === 'granted';
  $('#notify-enable').hidden = !permission.display.startsWith('prompt');
  $('#notify-status').textContent = nativeAlertsAllowed
    ? '✔ Notifications are on.'
    : 'Notifications are off. You can allow them in Android settings for this app.';
  $('#alert-hint').textContent = 'Timer alerts arrive even when the app is closed.';
}

// Android cannot download files from a web page, so offer the share sheet
async function shareBackup(filename, text) {
  const { uri } = await plugin('Filesystem').writeFile(
    { path: filename, data: text, directory: 'CACHE', encoding: 'utf8' });
  await plugin('Share').share({ title: filename, files: [uri] });
}

// GitHub sends you back to the app through its own address
async function handleReturnUrl(url) {
  if (!url?.startsWith(APP_RETURN_ADDRESS) || !localStorage.getItem(VERIFIER_KEY)) return;
  await finishSignIn(new URL(url).search);
  renderAccount();
  syncNow();
}

async function initNative() {
  if (!isNativeApp()) return;
  const notifications = plugin('LocalNotifications');
  notifications.createChannel({ id: 'timers', name: 'Timer alerts', importance: 4 }).catch(() => {});
  notifications.createChannel({ id: 'timers-quiet', name: 'Timer alerts (silent)', importance: 2 }).catch(() => {});
  renderNativeAlertStatus().catch(() => {});
  const app = plugin('App');
  app.addListener('appUrlOpen', ({ url }) => handleReturnUrl(url));
  app.addListener('resume', () => { tick(); syncNow(); });
  // In case Android closed the app while you were signing in
  const launch = await app.getLaunchUrl();
  await handleReturnUrl(launch?.url);
}
