'use strict';
/* =========================================================
   CLOUD: GitHub sign-in and sync with Supabase, using plain
   fetch (no library). The app still works without it:
   localStorage stays the main copy on each device.

   The running timer and break are NOT synced. They belong to
   the device you are using.
   ========================================================= */
const AUTH_KEY = 'bossfight.auth';          // sign-in tokens
const VERIFIER_KEY = 'bossfight.verifier';  // used once during sign-in
const SYNC_KEY = 'bossfight.sync';          // what was last synced
const SYNC_EVERY_MS = 60 * 1000;

const cloudConfigured = () => Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
// GitHub can only send you back to a web address, not to a file
const cloudAvailable = () => cloudConfigured() && (isNativeApp() || location.protocol.startsWith('http'));

let cloudMessage = '';
let syncing = false;
let syncTimeout = null;

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

/* ---------- Sign in (OAuth with PKCE) ---------- */
const base64Url = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const appAddress = () => (isNativeApp() ? APP_RETURN_ADDRESS : location.origin + location.pathname);

// PKCE: we keep a random secret and send only its fingerprint.
// A stolen sign-in code is useless without the secret.
async function signIn() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  localStorage.setItem(VERIFIER_KEY, verifier);
  const query = new URLSearchParams({
    provider: 'github',
    redirect_to: appAddress(),
    code_challenge: base64Url(new Uint8Array(hash)),
    code_challenge_method: 's256',
  });
  const address = `${SUPABASE_URL}/auth/v1/authorize?${query}`;
  // The app opens the phone's browser, so you never type a password inside the app
  if (isNativeApp()) await plugin('Browser').open({ url: address });
  else location.assign(address);
}

async function requestToken(grant, body) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = new Error('Sign-in failed');
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  const session = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    userId: data.user.id,
    name: data.user.user_metadata?.user_name || data.user.email || 'GitHub user',  // display only
  };
  writeJson(AUTH_KEY, session);
  return session;
}

// Runs when GitHub sends you back with ?code=... in the address
async function finishSignIn(search = location.search) {
  const query = new URLSearchParams(search);
  const code = query.get('code');
  const failed = query.get('error_description') || query.get('error');
  if (!code && !failed) return;
  if (!isNativeApp()) history.replaceState(null, '', appAddress());  // remove it from the address bar
  const verifier = localStorage.getItem(VERIFIER_KEY);
  localStorage.removeItem(VERIFIER_KEY);
  if (failed || !verifier) {
    cloudMessage = 'Sign-in did not finish. Please try again.';
    return;
  }
  try {
    await requestToken('pkce', { auth_code: code, code_verifier: verifier });
    announce('Signed in with GitHub.');
  } catch {
    cloudMessage = 'Sign-in did not finish. Please try again.';
  }
}

// A session with a token that is still valid, or null
async function freshSession() {
  const session = readJson(AUTH_KEY);
  if (!session) return null;
  if (session.expiresAt - Date.now() > 60 * 1000) return session;
  try {
    return await requestToken('refresh_token', { refresh_token: session.refreshToken });
  } catch (error) {
    if (error.status === 400 || error.status === 401) {
      localStorage.removeItem(AUTH_KEY);
      cloudMessage = 'Your sign-in expired. Please sign in again.';
      return null;
    }
    throw error;  // offline or server trouble: try again later
  }
}

async function signOut() {
  await syncNow();  // send the latest changes first
  const session = readJson(AUTH_KEY);
  localStorage.removeItem(AUTH_KEY);
  if (session) {
    fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.accessToken}` },
    }).catch(() => {});
  }
  cloudMessage = 'Signed out. Your bosses are still on this device.';
  renderAccount();
}

async function deleteAccount() {
  if (!confirm('Delete your account and all synced data? This cannot be undone.\n\n' +
      'Bosses on this device stay here.')) return;
  clearTimeout(syncTimeout);
  syncing = true;                 // no uploads while deleting
  try {
    const session = await freshSession();
    if (!session) return;
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/delete_account`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!response.ok) throw new Error(`Server error ${response.status}`);
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem(SYNC_KEY);
    cloudMessage = 'Account deleted.';
  } catch {
    cloudMessage = '✖ Could not delete the account. Nothing was changed.';
  } finally {
    syncing = false;
    renderAccount();
  }
}

/* ---------- Merging two copies ---------- */
// Same text for the same data, whatever order the keys are in
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
const same = (a, b) => canonical(a) === canonical(b);

// Bosses are sorted so two devices never disagree just about their order
const sortById = (bosses) => [...bosses].sort((a, b) => a.id.localeCompare(b.id));

const cloudCopy = (s) => ({
  version: 1, bosses: sortById(s.bosses), xpMs: s.xpMs, days: s.days, settings: s.settings,
});

const phaseFocus = (phases) => phases.reduce((sum, p) => sum + p.focusedMs, 0);

// Both devices changed the phases. When the phase lists line up with the
// last synced copy, ADD the focus each device gained (like XP), so work on
// two devices is not lost. Otherwise keep the copy with more work.
function mergePhases(base, mine, theirs) {
  const aligned = base && base.length === mine.length && base.length === theirs.length;
  if (!aligned) return phaseFocus(theirs) > phaseFocus(mine) ? theirs : mine;
  return mine.map((m, i) => {
    const [o, t] = [base[i], theirs[i]];
    const estimate = same(m.estimatedMinutes, o.estimatedMinutes) ? t.estimatedMinutes : m.estimatedMinutes;
    const gained = (m.focusedMs - o.focusedMs) + (t.focusedMs - o.focusedMs);
    const focusedMs = Math.min(estimate * 60000, Math.max(0, o.focusedMs + gained));
    return { ...m, estimatedMinutes: estimate, focusedMs };
  });
}

// "Focus today" per boss: same day adds up, otherwise the newer day wins
function mergeToday(base, mine, theirs) {
  if (!mine || !theirs) return mine || theirs;
  if (mine.date !== theirs.date) return mine.date > theirs.date ? mine : theirs;
  const before = base && base.date === mine.date ? base.ms : 0;
  return { date: mine.date, ms: Math.max(0, mine.ms + theirs.ms - before) };
}

// "base" is what both sides had after the last sync. Comparing with it
// tells us which side changed something.
function mergeBoss(base, mine, theirs) {
  const result = {};
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    let value;
    if (base && same(mine[key], base[key])) value = theirs[key];       // only they changed it
    else if (base && same(theirs[key], base[key])) value = mine[key];  // only I changed it
    else if (key === 'phases') value = mergePhases(base?.phases, mine.phases, theirs.phases);
    else if (key === 'today') value = mergeToday(base?.today, mine.today, theirs.today);
    else if (key === 'defeatedAt') value = mine[key] ?? theirs[key];
    else value = mine[key] ?? theirs[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function mergeData(base, mine, theirs) {
  const byId = (list) => new Map((list || []).map((b) => [b.id, b]));
  const old = byId(base?.bosses);
  const a = byId(mine.bosses);
  const b = byId(theirs.bosses);
  const bosses = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const [o, m, t] = [old.get(id), a.get(id), b.get(id)];
    if (m && t) bosses.push(mergeBoss(o, m, t));
    // Present on one side only: if it is unchanged, the other side deleted it
    else if (!(o && same(o, m || t))) bosses.push(m || t);
  }
  // Totals: add what each side gained. With no base, take the larger,
  // so the same data on two devices is not counted twice.
  const total = (o, m, t) => (base ? Math.max(0, (m || 0) + (t || 0) - (o || 0)) : Math.max(m || 0, t || 0));
  const days = {};
  for (const key of new Set([...Object.keys(mine.days), ...Object.keys(theirs.days)])) {
    days[key] = total(base?.days[key], mine.days[key], theirs.days[key]);
  }
  return {
    version: 1,
    bosses: sortById(bosses),
    xpMs: total(base?.xpMs, mine.xpMs, theirs.xpMs),
    days,
    settings: base && same(mine.settings, base.settings) ? theirs.settings : mine.settings,
  };
}

// Put merged data into the app without disturbing this device's timer
function applyCloudData(data) {
  state.bosses = data.bosses;
  state.xpMs = data.xpMs;
  state.days = data.days;
  state.settings = data.settings;
  if (state.timer && !state.bosses.some((b) => b.id === state.timer.bossId && b.defeatedAt === null)) {
    state.timer = null;
  }
  saveState();
  render();
  scheduleAlarm();
  scheduleReminders();
}

/* ---------- Talking to the database ---------- */
async function api(session, path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
  });
  if (response.status === 409) return [];  // someone else created the row first
  if (!response.ok) throw new Error(`Server error ${response.status}`);
  return response.json();
}

// One attempt. Returns false if another device saved at the same moment.
async function syncOnce(session) {
  const [row] = await api(session, `saves?select=data,version&user_id=eq.${session.userId}`);
  let theirs = null;
  if (row) {
    const parsed = parseData(JSON.stringify(row.data));
    // Never overwrite cloud data this version cannot fully read
    if (!parsed || parsed.skipped) throw new Error('Cloud data could not be read');
    theirs = cloudCopy(parsed.state);
  }

  let meta = readJson(SYNC_KEY);
  if (meta && meta.userId !== session.userId) {
    // This device was last used with a different account
    if (state.bosses.length && !confirm('This device has bosses from another account. ' +
        'Copy them into this account?\n\nCancel = do not copy (a backup is kept on this device).')) {
      backUp(JSON.stringify(state));
      state.timer = null;
      applyCloudData(cloudCopy(emptyState()));
    }
    meta = null;
    writeJson(SYNC_KEY, { userId: session.userId, base: null });
  }

  const mine = cloudCopy(state);
  const merged = theirs ? mergeData(meta?.base || null, mine, theirs) : mine;
  // Take a copy now, because the live state keeps changing while we wait
  const snapshot = JSON.parse(JSON.stringify(merged));
  if (!same(merged, mine)) applyCloudData(merged);

  if (!theirs || !same(snapshot, theirs)) {
    const saved = row
      ? await api(session, `saves?user_id=eq.${session.userId}&version=eq.${row.version}`, {
        method: 'PATCH',
        body: JSON.stringify({ data: snapshot, version: row.version + 1, updated_at: new Date().toISOString() }),
      })
      : await api(session, 'saves', { method: 'POST', body: JSON.stringify({ data: snapshot }) });
    if (!saved.length) return false;
  }
  writeJson(SYNC_KEY, { userId: session.userId, base: snapshot });
  return true;
}

async function syncNow() {
  if (!cloudAvailable() || syncing || !readJson(AUTH_KEY)) return;
  syncing = true;
  try {
    const session = await freshSession();
    if (session) {
      let done = false;
      for (let attempt = 0; attempt < 3 && !done; attempt += 1) done = await syncOnce(session);
      cloudMessage = done
        ? `✔ Synced at ${new Date().toLocaleTimeString([], { timeStyle: 'short' })}.`
        : 'Another device is saving. Will try again.';
    }
  } catch {
    cloudMessage = '✖ Could not sync. Your changes are safe on this device and will sync later.';
  } finally {
    syncing = false;
    renderAccount();
  }
}

// Wait a moment, so several quick changes become one upload
function scheduleSync() {
  clearTimeout(syncTimeout);
  syncTimeout = setTimeout(syncNow, 2000);
}

function renderAccount() {
  const session = readJson(AUTH_KEY);
  const available = cloudAvailable();
  $('#sign-in').hidden = !available || Boolean(session);
  $('#sync-now').hidden = !available || !session;
  $('#sign-out').hidden = !available || !session;
  $('#delete-account').hidden = !available || !session;
  let text = session ? `Signed in as ${session.name}.` : 'Sign in to share your bosses between devices.';
  if (!cloudConfigured()) text = 'Accounts are not set up yet. See the README.';
  else if (!available) text = 'Sign-in works on the published website, not when opening the file directly.';
  $('#account-text').textContent = text;
  $('#sync-status').textContent = cloudMessage;
}

async function initCloud() {
  $('#sign-in').addEventListener('click', () => signIn().catch(() => announce('Could not start sign-in.')));
  $('#sign-out').addEventListener('click', signOut);
  $('#delete-account').addEventListener('click', deleteAccount);
  $('#sync-now').addEventListener('click', syncNow);
  renderAccount();
  if (!cloudAvailable()) return;
  await finishSignIn();
  renderAccount();
  syncNow();
  setInterval(syncNow, SYNC_EVERY_MS);
  window.addEventListener('online', syncNow);
  document.addEventListener('visibilitychange', syncNow);
}
