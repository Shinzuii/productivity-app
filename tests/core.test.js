const { check, serve, openApp } = require('./helpers');

(async () => {
  const site = await serve();
  const { browser, page, errors, card, add, wait } = await openApp(site.url);
  const formError = () => page.textContent('#add-form .error');
  const hp = (name) => card(name).locator('.hp-text').textContent();

  check(await page.isVisible('#empty'), 'empty state');
  await add('x', '0', '2026-12-05T10:00');
  check(/more than 0/.test(await formError()), 'rejects 0 hours');
  await add('x', '1', '2026-11-29T10:00');
  check(/future/.test(await formError()), 'rejects a past deadline');

  await add('<img src=x onerror=alert(1)>', '1', '2026-12-05T10:00');
  check(await page.locator('#boss-list img').count() === 0, 'user text is not treated as HTML');
  await add('Essay', '0.5', '2026-12-06T10:00');

  await card('Essay').locator('[data-action=strike]').click();
  await wait('02:00');
  check(await hp('Essay') === 'HP 28 / 30', '2 minutes deal 2 damage');
  await card('Essay').locator('[data-action=pause]').click();
  await wait('10:00');
  check(await hp('Essay') === 'HP 28 / 30', 'pause deals no damage');
  await card('Essay').locator('[data-action=pause]').click();
  await page.reload();
  check(await card('Essay').locator('.timer').isVisible(), 'timer survives a refresh');
  await wait('30:00');
  check(await hp('Essay') === 'HP 25 / 30', 'strike stops after 5 minutes');

  await card('Essay').locator('[data-action=start]').click();
  await wait('25:00');
  check(await page.isVisible('#defeat-dialog'), 'asks if the task is done at 0 HP');
  await page.click('#defeat-no');
  await page.fill('#phase-hours', '0.25');
  await page.click('#phase-form button[type=submit]');
  check(await hp('Essay') === 'HP 15 / 15', 'phase 2 adds new HP');
  await card('Essay').locator('[data-action=start]').click();
  await wait('20:00');
  await page.click('#defeat-yes');
  check(await page.textContent('#trophy-count') === '1', 'defeated boss goes to the trophy room');

  for (const bad of ['{oops', 'null', '{"version":1,"bosses":[null,{"id":5}]}']) {
    await page.evaluate((v) => localStorage.setItem('bossfight.v1', v), bad);
    await page.reload();
    check(await page.isVisible('#notice') && await page.isVisible('#empty'), `survives damaged data ${bad}`);
  }
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  site.close();
})();
