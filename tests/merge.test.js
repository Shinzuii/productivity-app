// Checks for the patches in 1.1.0: sync merging, weekly copies, saved-copy restore.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { check, serve, openApp } = require('./helpers');

const MIN = 60000;

// cloud.js only defines functions, so it can be run on its own for the merge tests
const code = fs.readFileSync(path.join(__dirname, '..', 'cloud.js'), 'utf8') + '\n;({ mergeData });';
const { mergeData } = vm.runInContext(code, vm.createContext({}));

const boss = (extra = {}) => ({
  id: 'b1', name: 'W', createdAt: 1, deadline: 9e12, originalEstimateMinutes: 60,
  phases: [{ estimatedMinutes: 60, focusedMs: 0 }], defeatedAt: null, repeatWeekly: true, ...extra,
});
const data = (bosses, xpMs = 0) => ({ version: 1, bosses, xpMs, days: {}, settings: {} });
const focus = (minutes, extra = {}) => boss({ phases: [{ estimatedMinutes: 60, focusedMs: minutes * MIN }], ...extra });

(async () => {
  console.log('merge: weekly copies');
  // Two devices defeat the same weekly boss. Both make the copy "b1+1".
  const copy = { ...boss({ id: 'b1+1', deadline: 9e12 + 6048e5 }) };
  const merged = mergeData(data([boss()]),
    data([boss({ defeatedAt: 100, spawned: true }), copy]),
    data([boss({ defeatedAt: 200, spawned: true }), { ...copy, createdAt: 2 }]));
  check(merged.bosses.filter((b) => b.defeatedAt === null).length === 1, 'one next-week copy, not two');

  console.log('merge: focus from two devices');
  const base = data([boss()]);
  const both = mergeData(base, data([focus(25)], 25 * MIN), data([focus(15)], 15 * MIN));
  check(both.bosses[0].phases[0].focusedMs === 40 * MIN, 'focus from both devices is added (25 + 15 = 40)');
  check(both.xpMs === 40 * MIN, 'XP still matches');

  const capped = mergeData(base, data([focus(50)]), data([focus(40)]));
  check(capped.bosses[0].phases[0].focusedMs === 60 * MIN, 'focus never goes past the estimate');

  const one = mergeData(data([focus(10)]), data([focus(30)]), data([focus(10)]));
  check(one.bosses[0].phases[0].focusedMs === 30 * MIN, 'a change on one device only is kept');

  const todayA = boss({ today: { date: '2026-12-02', ms: 10 * MIN }, phases: [{ estimatedMinutes: 60, focusedMs: 10 * MIN }] });
  const todayB = boss({ today: { date: '2026-12-02', ms: 5 * MIN }, phases: [{ estimatedMinutes: 60, focusedMs: 5 * MIN }] });
  const day = mergeData(base, data([todayA]), data([todayB]));
  check(day.bosses[0].today.ms === 15 * MIN, "today's focus on the card is added too");

  const phases2 = (f) => boss({ phases: [{ estimatedMinutes: 60, focusedMs: 60 * MIN }, { estimatedMinutes: 30, focusedMs: f * MIN }] });
  const two = mergeData(data([phases2(0)]), data([phases2(10)]), data([phases2(5)]));
  check(two.bosses[0].phases[1].focusedMs === 15 * MIN, 'works on the right phase of a multi-phase boss');

  const server = await serve();
  console.log('weekly copy id');
  {
    const { browser, page, errors, add, card, saved } = await openApp(server.url);
    await add('Weekly', '1', '2026-12-02T12:00');
    await card('Weekly').locator('summary', { hasText: 'Edit or delete' }).click();
    await card('Weekly').locator('[data-action=edit]').click();
    await page.check('#edit-repeat');
    await page.click('#edit-form button[type=submit]');
    await card('Weekly').locator('[data-action=finish]').click();
    const ids = (await saved()).bosses.map((b) => b.id);
    check(ids.length === 2 && ids.some((id) => id.endsWith('+1')), 'copy id comes from its parent');
    // Finishing the copy makes "+2", not "+1+1"
    await card('Weekly').locator('[data-action=finish]').click();
    check((await saved()).bosses.some((b) => b.id.endsWith('+2') && !b.id.includes('+1')), 'next generation is +2');
    check(errors.length === 0, 'no page errors');
    await browser.close();
  }

  console.log('restore saved copy');
  {
    const { browser, page, errors, add, saved } = await openApp(server.url);
    // Reading a file takes time. Make it slow on purpose, so the test must
    // wait for the import to finish (a fast machine hides this).
    await page.addInitScript(() => {
      const read = File.prototype.text;
      File.prototype.text = function slowText() { return new Promise((done) => setTimeout(() => done(read.call(this)), 300)); };
    });
    await page.reload();
    await add('Precious', '1', '2026-12-05T12:00');
    await page.click('#tab-settings');
    check(await page.isHidden('#restore-backup'), 'no restore button without a saved copy');
    // Importing a different backup keeps the current data as the saved copy
    const empty = JSON.stringify({ version: 1, bosses: [], xpMs: 0, days: {}, timer: null, rest: null, settings: {} });
    // A folder of its own, so runs at the same time never share a file
    const file = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'bossfight-')), 'empty.json');
    fs.writeFileSync(file, empty);
    await page.setInputFiles('#import-file', file);
    // The import finishes a moment after the file is chosen
    const replaced = await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('bossfight.v1')).bosses.length === 0, null, { timeout: 5000 }
    ).then(() => true, () => false);
    check(replaced && (await saved()).bosses.length === 0, 'import replaced the data');
    await page.click('#tab-settings');
    check(await page.isVisible('#restore-backup'), 'restore button appears');
    await page.click('#restore-backup');
    check((await saved()).bosses.some((b) => b.name === 'Precious'), 'saved copy brings the boss back');

    // A damaged save starts fresh, and the copy can be restored
    await page.evaluate(() => localStorage.setItem('bossfight.backup', '{broken'));
    await page.click('#tab-settings');
    await page.click('#restore-backup');
    check((await saved()).bosses.some((b) => b.name === 'Precious'), 'a broken saved copy changes nothing');
    check(errors.length === 0, 'no page errors');
    await browser.close();
  }

  server.close();
})();
