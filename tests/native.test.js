// Fakes the Capacitor bridge to check the Android-only code paths
const { check } = require('./helpers');
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => {
    window.calls = [];
    window.listeners = {};
    const log = (name, value) => window.calls.push([name, value]);
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      LocalNotifications: {
        checkPermissions: async () => ({ display: 'granted' }),
        requestPermissions: async () => ({ display: 'granted' }),
        createChannel: async () => {},
        registerActionTypes: async (v) => log('types', v),
        addListener: (n, f) => { window.listeners[n] = f; },
        getPending: async () => ({ notifications: [] }),
        removeDeliveredNotificationsById: async (v) => log('removeDelivered', v),
        removeAllDeliveredNotifications: async () => log('removeAllDelivered', {}),
        cancel: async (v) => log('cancel', v),
        schedule: async (v) => log('schedule', v.notifications),
      },
      App: { addListener: () => {}, getLaunchUrl: async () => undefined },
      BossWidget: { update: async (v) => log('widget', v) },
    } };
  });
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}`);
  const sent = () => page.evaluate(() => window.calls.filter((c) => c[0] === 'schedule').flatMap((c) => c[1]));
  await page.fill('#add-name', 'Essay');
  await page.fill('#add-hours', '1');
  await page.fill('#add-deadline', '2030-01-01T10:00');
  await page.click('#add-form button[type=submit]');
  await page.waitForTimeout(300);
  check((await sent()).filter((n) => n.id >= 1000).length === 2, 'two deadline reminders scheduled');
  check(await page.evaluate(() => window.calls.some((c) => c[0] === 'widget' && c[1].name === 'Essay')), 'widget updated');
  await page.click('[data-action=start]');
  await page.waitForTimeout(300);
  check((await sent()).some((n) => n.id === 2 && n.actionTypeId === 'timer-running'), 'controls shown');
  const press = (id) => page.evaluate((actionId) => window.listeners.localNotificationActionPerformed({ actionId }), id);
  await press('pause');
  await press('pause');
  check(await page.evaluate(() => state.timer.startedAt === null), 'Pause button pauses, even if pressed twice');
  await press('stop');
  check(await page.evaluate(() => state.timer === null), 'Stop button stops');
  check(await page.evaluate(() => window.calls.some((c) => c[0] === 'removeDelivered' && c[1].ids[0] === 2)), 'only the controls notification is cleared');
  check(await page.evaluate(() => !window.calls.some((c) => c[0] === 'removeAllDelivered')), 'session alerts and reminders are not cleared');
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
})();
