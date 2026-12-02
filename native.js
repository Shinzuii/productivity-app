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

// Deadline reminders use ids from 1000 up, apart from the timer alarm
let reminderKey;

function setNativeReminders(bosses, enabled) {
  if (!isNativeApp()) return;
  const wanted = [];
  for (const boss of enabled ? bosses : []) {
    if (boss.defeatedAt !== null) continue;
    for (const r of remindersFor(boss)) {
      if (r.at > Date.now()) wanted.push({ at: r.at, title: reminderText(r.hours), body: boss.name });
    }
  }
  wanted.sort((a, b) => a.at - b.at);
  const list = wanted.slice(0, 40);        // Android limits pending alarms
  const key = JSON.stringify(list);
  if (key === reminderKey) return;
  reminderKey = key;
  alarmQueue = alarmQueue.then(async () => {
    const notifications = plugin('LocalNotifications');
    const { notifications: pending } = await notifications.getPending();
    const old = pending.filter((n) => n.id >= 1000).map((n) => ({ id: n.id }));
    if (old.length) await notifications.cancel({ notifications: old });
    if (!list.length) return;
    let permission = await notifications.checkPermissions();
    if (permission.display.startsWith('prompt')) permission = await notifications.requestPermissions();
    if (permission.display !== 'granted') return;
    nativeAlertsAllowed = true;
    await notifications.schedule({
      notifications: list.map((r, i) => ({
        id: 1000 + i, title: r.title, body: r.body, channelId: 'timers',
        schedule: { at: new Date(r.at), allowWhileIdle: true },
      })),
    });
  }).catch(() => { reminderKey = undefined; });
}

// A notification with Pause/Resume and Stop buttons while a timer exists.
// Pressing a button opens the app and does the action.
const CONTROLS_ID = 2;
let controlsKey;

function setNativeTimerControls() {
  if (!isNativeApp()) return;
  const t = state.timer;
  const paused = t && t.startedAt === null;
  const key = t ? `${t.bossId} ${paused} ${t.startedAt}` : 'none';
  if (key === controlsKey) return;
  controlsKey = key;
  const name = t ? findBoss(t.bossId).name : '';
  const ends = t && !paused
    ? new Date(Date.now() + t.durationMs - elapsedMs(t, Date.now()))
      .toLocaleTimeString([], { timeStyle: 'short' })
    : '';
  alarmQueue = alarmQueue.then(async () => {
    const notifications = plugin('LocalNotifications');
    await notifications.cancel({ notifications: [{ id: CONTROLS_ID }] });
    // Remove only our own controls notification, not the session alerts or reminders
    await notifications.removeDeliveredNotificationsById({ ids: [CONTROLS_ID] });
    if (!t) return;
    if ((await notifications.checkPermissions()).display !== 'granted') return;
    await notifications.schedule({
      notifications: [{
        id: CONTROLS_ID,
        title: paused ? `Paused: ${name}` : `Focusing: ${name}`,
        body: paused ? 'Resume when you are ready.' : `Session ends by ${ends}.`,
        channelId: 'timer-status',
        actionTypeId: paused ? 'timer-paused' : 'timer-running',
        ongoing: true,
      }],
    });
  }).catch(() => { controlsKey = undefined; });
}

function handleNotificationAction({ actionId }) {
  if (!state.timer) return;
  const { bossId, startedAt } = state.timer;
  if (actionId === 'stop') handleCardAction('stop', bossId);
  // Only toggle if the button still matches what the timer is doing
  else if ((actionId === 'pause' && startedAt !== null) || (actionId === 'resume' && startedAt === null)) {
    handleCardAction('pause', bossId);
  }
}

// Tell the home screen widget about the nearest deadline
let widgetKey;
function updateWidget() {
  if (!isNativeApp() || !window.Capacitor.Plugins.BossWidget) return;
  const [next] = state.bosses.filter((b) => b.defeatedAt === null).sort((a, b) => a.deadline - b.deadline);
  const data = { name: next ? next.name : '', deadline: next ? next.deadline : 0 };
  const key = JSON.stringify(data);
  if (key === widgetKey) return;
  widgetKey = key;
  plugin('BossWidget').update(data).catch(() => { widgetKey = undefined; });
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
  notifications.createChannel({ id: 'timer-status', name: 'Timer controls', importance: 2 }).catch(() => {});
  const stop = { id: 'stop', title: 'Stop' };
  await notifications.registerActionTypes({
    types: [
      { id: 'timer-running', actions: [{ id: 'pause', title: 'Pause' }, stop] },
      { id: 'timer-paused', actions: [{ id: 'resume', title: 'Resume' }, stop] },
    ],
  }).catch(() => {});
  notifications.addListener('localNotificationActionPerformed', handleNotificationAction);
  renderNativeAlertStatus().catch(() => {});
  const app = plugin('App');
  app.addListener('appUrlOpen', ({ url }) => handleReturnUrl(url));
  app.addListener('resume', () => { tick(); syncNow(); });
  // In case Android closed the app while you were signing in
  const launch = await app.getLaunchUrl();
  await handleReturnUrl(launch?.url);
}
