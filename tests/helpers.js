// Shared setup for the browser tests. Run all of them with: npm test
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
                '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let failures = 0;
function check(ok, name) {
  console.log(ok ? '  PASS' : '  FAIL', name);
  if (!ok) { failures += 1; process.exitCode = 1; }
}

// A tiny web server. "overrides" replaces files, for example config.js
function serve(overrides = {}) {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1) || 'index.html';
    const type = { 'Content-Type': TYPES[path.extname(name)] || 'text/plain' };
    if (name in overrides) { res.writeHead(200, type); res.end(overrides[name]); return; }
    fs.readFile(path.join(ROOT, name), (error, data) => {
      if (error) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, type);
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, () => resolve({ url: `http://localhost:${server.address().port}/`, close: () => server.close() }));
  });
}

// Opens the app with a clock we can move forward
async function openApp(url, { time = '2026-11-30T08:00:00' } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.clock.install({ time: new Date(time) });
  await page.goto(url);

  const card = (name) => page.locator('#boss-list .card')
    .filter({ has: page.locator('.boss-name', { hasText: name }) });
  const add = async (name, hours, deadline) => {
    await page.click('#tab-arena');
    if (!(await page.isVisible('#add-form'))) await page.click('#new-boss');
    await page.fill('#add-name', name);
    await page.fill('#add-hours', hours);
    await page.fill('#add-deadline', deadline);
    await page.click('#add-form button[type=submit]');
  };
  const wait = async (duration) => {
    await page.clock.fastForward(duration);
    await page.clock.runFor(1000);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bossfight.v1')));
  return { browser, page, errors, card, add, wait, saved };
}

module.exports = { check, serve, openApp };
