const { check, serve, openApp } = require('./helpers');

(async () => {
  const site = await serve();
  const { browser, page, errors, card, add, wait, saved } = await openApp(site.url);
  await add('Lab', '1', '2026-11-30T20:00');
  check((await card('Lab').locator('.tier').textContent()).includes('Enraged'), 'enraged within a day');

  // subtasks
  await card('Lab').locator('.parts summary').click();
  await card('Lab').locator('.part-input').fill('<b>Intro</b>');
  await card('Lab').locator('.part-input').press('Enter');
  check(await card('Lab').locator('.parts-list b').count() === 0, 'part text is not HTML');
  await card('Lab').locator('[data-part]').check();
  await wait('00:05');
  check((await card('Lab').locator('.parts-summary').textContent()) === 'Parts (1/1)', 'part ticked');

  // subjects and weekly repeat
  await page.click('#new-boss');
  await page.fill('#add-name', 'Quiz');
  await page.fill('#add-hours', '0.05');
  await page.fill('#add-deadline', '2026-12-02T12:00');
  await page.fill('#add-subject', 'Math');
  await page.check('#add-repeat');
  await page.click('#add-form button[type=submit]');
  await page.selectOption('#filter-subject', 'Math');
  check(await card('Lab').isHidden() && await card('Quiz').isVisible(), 'filter by subject');
  await card('Quiz').locator('[data-action=start]').click();
  await wait('04:00');
  await page.click('#defeat-yes');
  const quiz = (await saved()).bosses.filter((b) => b.name === 'Quiz');
  const next = quiz.find((b) => b.defeatedAt === null);
  check(quiz.length === 2 && new Date(next.deadline).getDate() === 9, 'next week appears');

  // stats and achievements
  await page.click('#tab-trophies');
  check((await page.textContent('#week-summary')).includes('1 defeated, 1 on time'), 'weekly stats');
  check((await page.textContent('#achievement-count')) === '(2/6)', 'achievements');
  await page.locator('[data-trophy=restore]').click();
  await page.click('#tab-arena');
  await page.selectOption('#filter-subject', '');
  await card('Quiz').first().locator('[data-action=confirm]').click();
  await page.click('#defeat-yes');
  check((await saved()).bosses.filter((b) => b.name === 'Quiz').length === 2, 'no duplicate repeat');

  // themes are locked until the level is reached
  await page.click('#tab-settings');
  check(await page.locator('#theme-select option[value=forest]').isDisabled(), 'theme locked');
  await page.evaluate(() => { state.xpMs = 250 * 60000; commit(); });
  await page.selectOption('#theme-select', 'forest');
  check(await page.getAttribute('body', 'data-theme') === 'forest', 'theme applied');
  for (const tab of ['#tab-arena', '#tab-trophies', '#tab-settings']) {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.click(tab);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `no sideways scroll ${tab}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tab-trophies');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/extras.png`, fullPage: true });
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  site.close();
})();
