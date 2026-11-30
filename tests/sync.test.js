// Two simulated devices syncing through a stand-in for Supabase
const crypto = require('crypto');
const { chromium } = require('playwright');
const { check, serve } = require('./helpers');

// Stand-in for Supabase. jsonb reorders keys, so the fake does too.
const rows = {}; let challenge = '';
const reorder = (v) => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().reverse().map((k) => [k, reorder(v[k])])) : v;
async function fake(context, user) {
  await context.route('https://fake.supabase.co/**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/auth/v1/authorize') {
      challenge = url.searchParams.get('code_challenge');
      return route.fulfill({ status: 302, headers: { location: url.searchParams.get('redirect_to') + '?code=abc' } });
    }
    if (url.pathname === '/auth/v1/token') {
      const body = req.postDataJSON();
      if (url.searchParams.get('grant_type') === 'pkce' &&
          crypto.createHash('sha256').update(body.code_verifier).digest('base64url') !== challenge) return json({}, 400);
      return json({ access_token: user, refresh_token: 'r', expires_in: 3600, user: { id: user, user_metadata: { user_name: user } } });
    }
    if (url.pathname === '/auth/v1/logout') return json({});
    const id = req.headers().authorization.slice(7);
    if (req.method() === 'GET') return json(rows[id] ? [{ data: reorder(rows[id].data), version: rows[id].version }] : []);
    if (req.method() === 'POST') { if (rows[id]) return json({}, 409); rows[id] = { data: req.postDataJSON().data, version: 1 }; return json([rows[id]], 201); }
    if (url.searchParams.get('version') !== `eq.${rows[id].version}`) return json([]);
    rows[id] = { data: req.postDataJSON().data, version: req.postDataJSON().version }; return json([rows[id]]);
  });
}
(async () => {
  const site = await serve({ 'config.js': "const SUPABASE_URL='https://fake.supabase.co';const SUPABASE_PUBLISHABLE_KEY='sb_publishable_test';" });
  const browser = await chromium.launch(); const errors = [];
  const device = async (user = 'alice') => {
    const context = await browser.newContext({ serviceWorkers: 'block' }); await fake(context, user);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
    await page.goto(site.url);
    return page;
  };
  const add = async (p, name) => {
    await p.click('#tab-arena');
    if (!(await p.isVisible('#add-form'))) await p.click('#new-boss');
    await p.fill('#add-name', name); await p.fill('#add-hours', '1'); await p.fill('#add-deadline', '2030-01-01T10:00');
    await p.click('#add-form button[type=submit]');
  };
  const signIn = async (p) => { await p.click('#tab-settings'); await p.click('#sign-in'); await p.waitForURL(site.url); await p.waitForFunction(() => document.querySelector('#sync-status').textContent.includes('Synced')); };
  const sync = async (p) => { await p.evaluate(() => syncNow()); await p.waitForTimeout(150); };
  const names = (p) => p.evaluate(() => state.bosses.map((b) => b.name).sort().join(','));
  const cloudNames = (u = 'alice') => rows[u].data.bosses.map((b) => b.name).sort().join(',');

  const a = await device(); await add(a, 'Laptop'); await signIn(a);
  check(cloudNames() === 'Laptop', 'first device uploads');
  const b = await device(); await add(b, 'Phone'); await signIn(b);
  await sync(a);
  check(await names(a) === 'Laptop,Phone' && await names(b) === 'Laptop,Phone', 'first sign-in merges, loses nothing');
  const v = rows.alice.version; await sync(a); await sync(b);
  check(rows.alice.version === v, 'no uploads when nothing changed');

  // timer on one device, rename on the other
  await a.click('#tab-arena');
  await a.evaluate(() => { startTimer(state.bosses.find((x) => x.name === 'Laptop').id, 25); state.timer.startedAt -= 180000; commit(); tick(); });
  await b.evaluate(() => { state.bosses.find((x) => x.name === 'Laptop').name = 'Renamed'; commit(); });
  await sync(b); await sync(a); await sync(b);
  const got = await b.evaluate(() => { const x = state.bosses.find((y) => y.name === 'Renamed'); return x && [hpLeft(x), state.timer, state.xpMs >= 180000]; });
  check(got && got[0] === 57 && got[1] === null && got[2], 'rename and focus both kept; timer not copied');
  check(await a.evaluate(() => state.timer !== null), 'running timer stays on its device');

  await b.evaluate(() => { deleteBoss(state.bosses.find((x) => x.name === 'Phone').id); commit(); });
  await add(a, 'Third');
  await sync(b); await sync(a); await sync(b);
  check(await names(a) === 'Renamed,Third' && await names(b) === 'Renamed,Third' && cloudNames() === 'Renamed,Third', 'delete and add both propagate');

  await b.reload(); await b.waitForTimeout(300);
  check((await b.textContent('#account-text')).includes('alice'), 'stays signed in after reload');
  rows.alice.data = { version: 99 }; await sync(a);
  check(rows.alice.data.version === 99 && (await names(a)) === 'Renamed,Third', 'unreadable cloud data is not overwritten');
  await a.click('#tab-settings'); await a.click('#sign-out');
  await a.waitForSelector('#sign-in', { state: 'visible' });
  check(await names(a) === 'Renamed,Third', 'sign out keeps local bosses');
  check(errors.length === 0, `no page errors ${errors.join('|')}`);
  await browser.close(); site.close();
})();

