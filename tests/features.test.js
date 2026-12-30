const { check, serve, openApp } = require('./helpers');

(async () => {
  const site = await serve();
  const { browser, page, errors, card, add, wait, saved } = await openApp(site.url);
  const status = () => page.textContent('#status');

  // deadline reminders
  await add('Report', '1', '2026-12-02T08:00');
  await add('Soon', '1', '2026-11-30T10:00');
  await wait('01:30');
  check(!(await status()).includes('1 day'), 'no instant "1 day" reminder for a task added late');
  await wait('01:00:00');
  check((await status()).includes('1 hour left'), '1 hour reminder');
  await wait('23:00:00');
  check((await status()).includes('1 day left'), '1 day reminder');

  // custom lengths
  await page.click('#tab-settings');
  await page.fill('#len-focus', '10');
  await page.locator('#len-focus').blur();
  await page.fill('#len-break', '0');
  await page.locator('#len-break').blur();
  check((await saved()).settings.breakMinutes === 5, 'rejects a 0 minute break');
  await page.click('#tab-arena');
  check((await card('Report').locator('[data-action=start]').textContent()).includes('10 min'), 'button shows new length');
  await card('Report').locator('[data-action=start]').click();
  await wait('10:00');
  check(await card('Report').locator('.hp-text').textContent() === 'HP 50 / 60', '10 minute session');
  check(await page.isVisible('#rest'), 'break offered');

  // undo
  await card('Report').locator('summary', { hasText: 'Edit or delete' }).click();
  await card('Report').locator('[data-action=delete]').click();
  check(await card('Report').count() === 0, 'deleted');
  await page.click('#undo-button');
  check(await card('Report').count() === 1, 'undo restores it');

  // deleting the boss you are focusing and undoing keeps the time, paused
  check(await page.isVisible('#arena-summary'), 'arena summary is visible');
  const activeCount = await page.evaluate(() => state.bosses.filter((b) => b.defeatedAt === null).length);
  check(await page.textContent('#summary-active') === String(activeCount), 'arena summary counts active bosses');
  await card('Report').locator('[data-action=start]').click();
  await wait('01:00');
  await card('Report').locator('summary', { hasText: 'Edit or delete' }).click();
  await card('Report').locator('[data-action=delete]').click();
  check(await card('Report').count() === 0, 'deleted while focusing');
  await page.click('#undo-button');
  const restored = await saved();
  check(restored.timer && restored.timer.startedAt === null, 'undo brings the timer back paused');
  check((await card('Report').locator('.timer').textContent()).includes('Paused'), 'card shows the paused timer');
  const hpBefore = await card('Report').locator('.hp-text').textContent();
  await card('Report').locator('[data-action=pause]').click();
  await wait('01:00');
  check((await card('Report').locator('.hp-text').textContent()) !== hpBefore, 'resumed timer keeps counting');
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  site.close();
})();
