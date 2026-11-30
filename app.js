'use strict';

/* =========================================================
   1. CONSTANTS (safe to edit)
   ========================================================= */
const FOCUS_HOURS_PER_DAY = 4;   // used by the danger warning
const FOCUS_MINUTES = 25;
const STRIKE_MINUTES = 5;
const BREAK_MINUTES = 5;
const MAX_HOURS = 1000;          // stops typos like 100000 hours

const STORAGE_KEY = 'bossfight.v1';
const BACKUP_KEY = 'bossfight.backup';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SPRITES = ['🐉', '👹', '👾', '🦂', '🐙', '🧟', '🦖', '👻'];

/* =========================================================
   2. STORAGE (the only code that touches localStorage)
   ========================================================= */
function emptyState() {
  return {
    version: 1,
    bosses: [],
    timer: null,
    rest: null,               // break: null, or { endsAt } (null = offered)
    xpMs: 0,                  // all focused time ever
    days: {},                 // "2026-11-30" -> focused ms that day
    settings: { sound: true },
  };
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

function isValidBoss(b) {
  return Boolean(b) &&
    typeof b.id === 'string' &&
    typeof b.name === 'string' &&
    isNumber(b.createdAt) &&
    isNumber(b.deadline) &&
    isNumber(b.originalEstimateMinutes) &&
    (b.defeatedAt === null || isNumber(b.defeatedAt)) &&
    Array.isArray(b.phases) && b.phases.length > 0 &&
    b.phases.every((p) => p && isNumber(p.estimatedMinutes) && p.estimatedMinutes > 0 &&
                          isNumber(p.focusedMs) && p.focusedMs >= 0);
}

function isValidTimer(t, bosses) {
  return Boolean(t) &&
    isNumber(t.durationMs) && isNumber(t.creditedMs) && isNumber(t.accumulatedMs) &&
    (t.startedAt === null || isNumber(t.startedAt)) &&
    bosses.some((b) => b.id === t.bossId && b.defeatedAt === null);
}

// Turns saved text into a safe state. Returns null if unusable.
// Used both for localStorage and for imported backup files.
function parseData(raw) {
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || data.version !== 1 || !Array.isArray(data.bosses)) return null;

  // Keep the good bosses even if some are broken
  const seen = new Set();
  const bosses = data.bosses.filter((b) => {
    if (!isValidBoss(b) || seen.has(b.id)) return false;
    seen.add(b.id);
    return true;
  });
  for (const boss of bosses) {
    if (!(boss.today && typeof boss.today.date === 'string' && isNumber(boss.today.ms))) delete boss.today;
    // Older trophies that reached 0 HP were fully timed
    if (boss.defeatedAt !== null && boss.tracked === undefined && hpLeft(boss) === 0) boss.tracked = true;
  }

  const clean = emptyState();
  clean.bosses = bosses;
  clean.timer = isValidTimer(data.timer, bosses) ? data.timer : null;
  const rest = data.rest;
  if (rest && (rest.endsAt === null || isNumber(rest.endsAt))) clean.rest = { endsAt: rest.endsAt };
  // Data saved before XP existed: count the focus already on the bosses
  clean.xpMs = isNumber(data.xpMs) && data.xpMs >= 0
    ? data.xpMs
    : bosses.reduce((sum, b) => sum + totalFocusedMs(b), 0);
  for (const [key, ms] of Object.entries(data.days || {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && isNumber(ms) && ms > 0) clean.days[key] = ms;
  }
  clean.settings.sound = data.settings?.sound !== false;
  return { state: clean, skipped: data.bosses.length - bosses.length };
}

// Never throws. Returns { state, warning }.
function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { state: emptyState(), warning: 'Storage is blocked, so progress will not be saved.' };
  }
  if (raw === null) return { state: emptyState(), warning: '' };  // first visit

  const parsed = parseData(raw);
  if (!parsed) {
    backUp(raw);
    return { state: emptyState(), warning: 'Saved data was damaged. Starting fresh (a backup copy was attempted).' };
  }
  let warning = '';
  if (parsed.skipped > 0) {
    backUp(raw);
    warning = 'Some damaged bosses were skipped (a backup copy was attempted).';
  }
  return { state: parsed.state, warning };
}

function backUp(raw) {
  try { localStorage.setItem(BACKUP_KEY, raw); } catch { /* nothing else we can do */ }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showNotice('Could not save. Storage may be full or blocked.');
  }
}

/* =========================================================
   3. STATE (rules of the game, no DOM code here)
   ========================================================= */
let state = emptyState();

const findBoss = (id) => state.bosses.find((b) => b.id === id);
const currentPhase = (boss) => boss.phases[boss.phases.length - 1];
const maxHp = (boss) => currentPhase(boss).estimatedMinutes;

// 1 damage per FULL focused minute. Leftover seconds stay in focusedMs.
function hpLeft(boss) {
  const damage = Math.floor(currentPhase(boss).focusedMs / MINUTE);
  return Math.max(0, maxHp(boss) - damage);
}

const totalEstimatedMinutes = (boss) => boss.phases.reduce((sum, p) => sum + p.estimatedMinutes, 0);
const totalFocusedMs = (boss) => boss.phases.reduce((sum, p) => sum + p.focusedMs, 0);

// Returns 'defeated-pending', 'overdue', 'danger' or 'normal'
function bossStatus(boss, now) {
  if (hpLeft(boss) === 0) return 'defeated-pending';
  if (boss.deadline <= now) return 'overdue';
  return workMsLeft(boss) > focusMsAvailable(boss, now) ? 'danger' : 'normal';
}

const workMsLeft = (boss) => maxHp(boss) * MINUTE - currentPhase(boss).focusedMs;

// "Days left" can be a fraction: 12 hours left = 0.5 days = 2 focus hours
const focusMsAvailable = (boss, now) =>
  (Math.max(0, boss.deadline - now) / DAY) * FOCUS_HOURS_PER_DAY * HOUR;

const hoursToMinutes = (hours) => Math.max(1, Math.round(hours * 60));

// Returns an error message, or '' when the hours are fine
function checkHours(text) {
  const hours = Number(text);
  if (text.trim() === '' || !Number.isFinite(hours) || hours <= 0) return 'Hours must be more than 0.';
  if (hours > MAX_HOURS) return `Hours must be ${MAX_HOURS} or less.`;
  return '';
}

function addBoss(name, minutes, deadline) {
  state.bosses.push({
    id: 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name,
    createdAt: Date.now(),
    deadline,
    originalEstimateMinutes: minutes,
    phases: [{ estimatedMinutes: minutes, focusedMs: 0 }],
    defeatedAt: null,
  });
}

function editBoss(boss, name, minutes, deadline) {
  boss.name = name;
  boss.deadline = deadline;
  // Fixing a typo before any work also fixes the "first guess"
  if (boss.phases.length === 1 && currentPhase(boss).focusedMs === 0) {
    boss.originalEstimateMinutes = minutes;
  }
  currentPhase(boss).estimatedMinutes = minutes;
}

function deleteBoss(id) {
  if (state.timer && state.timer.bossId === id) state.timer = null;
  state.bosses = state.bosses.filter((b) => b.id !== id);
}

// tracked = was all the work done with the timer? (for estimate learning)
function markDefeated(boss, tracked) {
  if (state.timer && state.timer.bossId === boss.id) state.timer = null;
  boss.defeatedAt = Date.now();
  boss.tracked = tracked;
}

// Undo a victory: the boss returns with the HP it had
function restoreBoss(boss) {
  boss.defeatedAt = null;
  delete boss.tracked;
}

function startNewPhase(boss, minutes) {
  boss.phases.push({ estimatedMinutes: minutes, focusedMs: 0 });
}

/* =========================================================
   4. TIMER
   We never count ticks, because browsers slow down intervals
   in background tabs. Instead we save WHEN the timer started
   and subtract that from the current time.

     accumulatedMs  time from before the last pause
     startedAt      when it was last resumed (null = paused)
     creditedMs     how much has already been dealt as damage
   ========================================================= */
function elapsedMs(timer, now) {
  const running = timer.startedAt === null ? 0 : Math.max(0, now - timer.startedAt);
  return Math.min(timer.durationMs, timer.accumulatedMs + running);
}

function startTimer(bossId, minutes) {
  if (state.timer) return;  // only one timer at a time
  state.rest = null;        // fighting again ends the break
  state.timer = {
    bossId,
    durationMs: minutes * MINUTE,
    creditedMs: 0,
    accumulatedMs: 0,
    startedAt: Date.now(),
  };
}

// Give the boss any time not yet counted. Calling this twice in a row
// does no extra damage, so it is safe after a refresh.
// Returns 'defeated', 'complete' or '' (still going / no timer).
function applyTimer(now) {
  const timer = state.timer;
  if (!timer) return '';
  const boss = findBoss(timer.bossId);
  const phase = currentPhase(boss);

  const elapsed = elapsedMs(timer, now);
  const uncounted = Math.max(0, elapsed - timer.creditedMs);
  const needed = Math.max(0, maxHp(boss) * MINUTE - phase.focusedMs);
  const added = Math.min(uncounted, needed);       // no overkill
  phase.focusedMs += added;
  // When did this focus happen? If the page was closed, it was when the
  // session ended, not now. This keeps streaks on the correct day.
  const at = timer.startedAt === null
    ? now
    : Math.min(now, timer.startedAt + timer.durationMs - timer.accumulatedMs);
  recordFocus(boss, added, at);
  timer.creditedMs = Math.max(timer.creditedMs, elapsed);

  if (hpLeft(boss) === 0) { state.timer = null; return 'defeated'; }
  if (elapsed >= timer.durationMs) { state.timer = null; return 'complete'; }
  return '';
}

function togglePause() {
  const timer = state.timer;
  if (!timer) return;
  if (timer.startedAt === null) {
    timer.startedAt = Date.now();                       // resume
  } else {
    timer.accumulatedMs = elapsedMs(timer, Date.now()); // pause
    timer.startedAt = null;
  }
}

/* =========================================================
   5. FORMATTING
   ========================================================= */
const pad = (n) => String(n).padStart(2, '0');

function formatCountdown(ms) {
  const total = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const clock = `${pad(hours)}h ${pad(mins)}m ${pad(total % 60)}s`;
  return days > 0 ? `${days}d ${clock}` : clock;
}

function formatDuration(ms) {
  const mins = Math.floor(ms / MINUTE);
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${pad(mins % 60)}m`;
}

function formatClock(ms) {
  const total = Math.ceil(ms / 1000);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const formatDate = (ts) =>
  new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// <input type="datetime-local"> wants local time as YYYY-MM-DDTHH:MM
function toInputValue(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
         `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Same icon every time for the same boss
function spriteFor(id) {
  let sum = 0;
  for (const ch of id) sum += ch.charCodeAt(0);
  return SPRITES[sum % SPRITES.length];
}

/* =========================================================
   6. RENDERING (reads state, updates the page)
   User text always goes through textContent, never innerHTML.
   ========================================================= */
const $ = (selector) => document.querySelector(selector);
const cards = new Map();  // boss id -> its <li>, so we can update in place

function showNotice(message) {
  const el = $('#notice');
  el.textContent = message;
  el.hidden = !message;
}

let toastTimeout = null;

// A short pop-up message that clears itself
function announce(message) {
  $('#status').textContent = message;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $('#status').textContent = ''; }, 5000);
}

function createCard(boss) {
  const card = $('#boss-template').content.firstElementChild.cloneNode(true);
  card.dataset.id = boss.id;
  // Labels follow the constants at the top of this file
  card.querySelector('[data-action="start"]').textContent = `Start focus (${FOCUS_MINUTES} min)`;
  card.querySelector('[data-action="strike"]').textContent = `First strike (${STRIKE_MINUTES} min)`;
  card.querySelector('.sprite').textContent = spriteFor(boss.id);
  card.addEventListener('animationend', (event) => {
    // Child animations bubble up here too, so check which one ended
    if (event.target === card) card.classList.remove('hit');
  });
  return card;
}

// A "-3" that floats up and then removes itself
function showDamage(card, amount) {
  const el = document.createElement('span');
  el.className = 'damage';
  el.setAttribute('aria-hidden', 'true');  // the HP text already says it
  el.textContent = `-${amount}`;
  el.addEventListener('animationend', () => el.remove());
  card.append(el);
}

function showVictory() {
  const el = document.createElement('div');
  el.className = 'victory';
  el.setAttribute('aria-hidden', 'true');
  el.textContent = '💥 🏆 💥 VICTORY!';
  document.body.append(el);
  setTimeout(() => el.remove(), 1600);
}

// Cards are reused rather than rebuilt every second.
// Rebuilding would throw away keyboard focus and restart animations.
function updateCard(card, boss, now) {
  const q = (s) => card.querySelector(s);
  const hp = hpLeft(boss);
  const max = maxHp(boss);
  const status = bossStatus(boss, now);
  const timer = state.timer && state.timer.bossId === boss.id ? state.timer : null;

  q('.boss-name').textContent = boss.name;
  q('.tier').textContent = bossTier(boss);
  q('.due').textContent = `Due ${formatDate(boss.deadline)}`;
  q('.phase').textContent = boss.phases.length > 1 ? `Phase ${boss.phases.length}` : '';
  q('.phase').hidden = boss.phases.length === 1;

  // Shake only when HP drops while the SAME phase is on screen
  const previous = Number(card.dataset.hp);
  if (card.dataset.phase === String(boss.phases.length) && hp < previous) {
    card.classList.remove('hit');
    void card.offsetWidth;          // forces a reflow so the animation restarts
    card.classList.add('hit');
    showDamage(card, previous - hp);
  }
  card.dataset.hp = hp;
  card.dataset.phase = boss.phases.length;

  const bar = q('.hp-bar');
  bar.setAttribute('aria-valuemax', max);
  bar.setAttribute('aria-valuenow', hp);
  bar.setAttribute('aria-label', `${boss.name} HP`);
  q('.hp-fill').style.width = `${(hp / max) * 100}%`;
  q('.hp-text').textContent = `HP ${hp} / ${max}`;

  q('.countdown').textContent = boss.deadline > now
    ? `⏳ ${formatCountdown(boss.deadline - now)} left`
    : `⌛ ${formatCountdown(now - boss.deadline)} past deadline`;

  // Words and icons, so the state does not depend on color
  const labels = {
    danger: '⚠️ DANGER',
    overdue: '💀 OVERDUE',
    'defeated-pending': '🏁 HP 0: confirm your victory',
    normal: '',
  };
  card.classList.toggle('is-danger', status === 'danger');
  card.classList.toggle('is-overdue', status === 'overdue');
  card.classList.toggle('is-active', Boolean(timer));
  q('.badge').textContent = labels[status];
  q('.badge').hidden = !labels[status];

  // Explain the danger with numbers, so you know how bad it is
  q('.risk').hidden = status !== 'danger';
  if (status === 'danger') {
    q('.risk').textContent = `${formatDuration(workMsLeft(boss))} of work left, but only ` +
      `${formatDuration(focusMsAvailable(boss, now))} of focus time at ${FOCUS_HOURS_PER_DAY}h a day.`;
  }

  q('.session').hidden = !timer;
  if (timer) {
    const elapsed = elapsedMs(timer, now);
    const word = timer.startedAt === null ? '⏸ Paused' : '🗡️ Focusing';
    q('.timer').textContent = `${word} ${formatClock(timer.durationMs - elapsed)}`;
    q('.session-fill').style.width = `${(elapsed / timer.durationMs) * 100}%`;
  }

  const done = hp === 0;
  const busy = Boolean(state.timer) && !timer;  // another boss has the timer
  const button = (name) => q(`[data-action="${name}"]`);
  button('start').hidden = Boolean(timer) || busy || done;
  button('strike').hidden = Boolean(timer) || busy || done;
  button('pause').hidden = !timer;
  button('stop').hidden = !timer;
  button('confirm').hidden = !done;
  button('finish').hidden = done;
  button('pause').textContent = timer && timer.startedAt === null ? 'Resume' : 'Pause';

  q('.busy-note').hidden = !busy || done;
  if (busy) {
    q('.busy-note').textContent = `🔒 Timer is running on "${findBoss(state.timer.bossId).name}".`;
  }
}

const isFighting = (boss) => Number(state.timer?.bossId === boss.id);

function renderArena(now) {
  const list = $('#boss-list');
  const active = state.bosses
    .filter((b) => b.defeatedAt === null)
    // The boss you are fighting goes first, then the nearest deadline
    .sort((a, b) => isFighting(b) - isFighting(a) || a.deadline - b.deadline);

  for (const [id, card] of cards) {
    if (!active.some((b) => b.id === id)) { card.remove(); cards.delete(id); }
  }

  active.forEach((boss, index) => {
    if (!cards.has(boss.id)) cards.set(boss.id, createCard(boss));
    const card = cards.get(boss.id);
    updateCard(card, boss, now);
    // Only move a card if it is out of order
    if (list.children[index] !== card) list.insertBefore(card, list.children[index] || null);
  });

  // With no bosses the form is always open; otherwise the button toggles it
  const none = active.length === 0;
  $('#empty').hidden = !none;
  $('#new-boss').hidden = none;
  $('#add-cancel').hidden = none;
  $('#add-form').hidden = !none && !formOpen;
  $('#new-boss').setAttribute('aria-expanded', String(formOpen));
}

function renderTrophies() {
  const defeated = state.bosses
    .filter((b) => b.defeatedAt !== null)
    .sort((a, b) => b.defeatedAt - a.defeatedAt);

  $('#trophy-count').textContent = defeated.length;
  $('#trophy-empty').hidden = defeated.length > 0;

  const items = defeated.map((boss) => {
    const li = document.createElement('li');
    li.className = 'card trophy';
    const title = document.createElement('h3');
    title.textContent = `🏆 ${boss.name}`;
    const details = document.createElement('dl');
    const rows = [
      ['Estimated', formatDuration(totalEstimatedMinutes(boss) * MINUTE)],
      ['Focused', formatDuration(totalFocusedMs(boss))],
      ['Defeated', formatDate(boss.defeatedAt)],
    ];
    if (boss.phases.length > 1) rows.push(['Phases', String(boss.phases.length)]);
    for (const [label, value] of rows) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      details.append(dt, dd);
    }
    const actions = document.createElement('div');
    actions.className = 'actions';
    for (const [action, text, style] of [['restore', 'Back to arena', ''], ['remove', 'Delete', 'danger-btn']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.trophy = action;
      button.dataset.id = boss.id;
      button.className = style;
      button.textContent = text;
      actions.append(button);
    }
    li.append(title, details, actions);
    return li;
  });
  $('#trophy-list').replaceChildren(...items);
}

function renderHud() {
  const { level, into } = levelInfo();
  const streak = streakDays(Date.now());
  $('#level-text').textContent = `Level ${level} · ${into}/${XP_PER_LEVEL} XP`;
  $('#streak-text').textContent = streak ? `· 🔥 ${streak}-day streak` : '· No streak yet';
  $('#xp-bar').setAttribute('aria-valuemax', XP_PER_LEVEL);
  $('#xp-bar').setAttribute('aria-valuenow', into);
  $('#xp-fill').style.width = `${(into / XP_PER_LEVEL) * 100}%`;
}

function renderPlan() {
  const plan = dailyPlan(Date.now());
  $('#plan').hidden = plan.length === 0;
  const total = plan.reduce((sum, item) => sum + item.ms, 0);
  $('#plan-total').textContent = total ? `${formatDuration(total)} to go` : 'done for today ✔';
  const items = plan.map(({ boss, ms }) => {
    const li = document.createElement('li');
    li.textContent = ms ? `${boss.name}: ${formatDuration(ms)}` : `${boss.name}: done for today ✔`;
    return li;
  });
  $('#plan-list').replaceChildren(...items);
  const tooMuch = total > FOCUS_HOURS_PER_DAY * HOUR;
  $('#plan-warning').hidden = !tooMuch;
  $('#plan-warning').textContent = `⚠️ That is more than your ${FOCUS_HOURS_PER_DAY} focus hours a day.`;
}

function renderRest() {
  const rest = state.rest;
  $('#rest').hidden = !rest;
  if (!rest) return;
  const offered = rest.endsAt === null;
  const text = offered
    ? '☕ Nice work. Take a short break?'
    : `☕ Break: ${formatClock(Math.max(0, rest.endsAt - Date.now()))}`;
  if ($('#rest-text').textContent !== text) $('#rest-text').textContent = text;
  $('#rest-start').hidden = !offered;
  $('#rest-start').textContent = `Start ${BREAK_MINUTES}-min break`;
  $('#rest-end').textContent = offered ? 'Skip' : 'End break';
}

function renderLearning() {
  const { ratio, count } = estimateRatio();
  $('#learning').textContent = ratio === null
    ? `Estimate learning: ${count} of ${MIN_TROPHIES_TO_LEARN} fully timed victories so far.`
    : `📈 Your tasks usually take ${ratio.toFixed(1)}× your first guess (from ${count} victories).`;
  renderEstimateHint();
}

// Under the hours field: what your history says about this guess
function renderEstimateHint() {
  const { ratio } = estimateRatio();
  const hours = Number($('#add-hours').value);
  const show = ratio !== null && hours > 0 && hours <= MAX_HOURS;
  $('#estimate-hint').hidden = !show;
  if (show) {
    $('#estimate-hint').textContent =
      `📈 Based on your history, this may take about ${formatDuration(hours * ratio * HOUR)}.`;
  }
}

function renderSettings() {
  $('#sound-toggle').checked = state.settings.sound;
  if (isNativeApp()) {
    renderNativeAlertStatus().catch(() => {});
    return;
  }
  const supported = 'Notification' in window;
  const permission = supported ? Notification.permission : 'unsupported';
  $('#notify-enable').hidden = permission !== 'default';
  $('#notify-status').textContent = {
    granted: '✔ Notifications are on.',
    denied: '✖ Notifications are blocked. Allow them in your browser settings for this site.',
    unsupported: 'This browser does not support notifications.',
    default: 'Notifications are off.',
  }[permission];
}

// Everything that can change while a timer runs
function renderLive() {
  renderArena(Date.now());
  renderHud();
  renderPlan();
  renderRest();
  renderTitle();
}

// Full redraw: use after bosses are added, changed or removed
function render() {
  renderLive();
  renderTrophies();
  renderLearning();
  renderSettings();
}

// The tab title shows the timer even when you are in another tab
function renderTitle() {
  const t = state.timer;
  document.title = t
    ? `${formatClock(t.durationMs - elapsedMs(t, Date.now()))} · Boss Fight`
    : 'Boss Fight';
}

/* =========================================================
   7. EVENTS (connect buttons to state, then save and render)
   ========================================================= */
let editingId = null;
let defeatId = null;
let formOpen = false;

function setFormOpen(open) {
  formOpen = open;
  renderArena(Date.now());
}

function closeAddForm() {
  $('#add-form').reset();
  clearErrors($('#add-form'));
  setFormOpen(false);
  if (!$('#new-boss').hidden) $('#new-boss').focus();
}

function clearErrors(form) {
  form.querySelector('.error').textContent = '';
  for (const input of form.querySelectorAll('input')) input.removeAttribute('aria-invalid');
}

function commit() {
  saveState();
  render();
  scheduleAlarm();
  scheduleSync();
}

// A one-off timeout for the exact end time. Background tabs can delay
// the every-second interval by up to a minute, which makes alerts late.
let alarm = null;
function scheduleAlarm() {
  clearTimeout(alarm);
  const t = state.timer;
  let wait = null;
  let title = '';
  let body = '';
  if (t && t.startedAt !== null) {
    // The session ends early if the boss runs out of HP first
    const boss = findBoss(t.bossId);
    const sessionLeft = t.durationMs - elapsedMs(t, Date.now());
    const bossLeft = workMsLeft(boss) - (elapsedMs(t, Date.now()) - t.creditedMs);
    wait = Math.min(sessionLeft, bossLeft);
    title = bossLeft <= sessionLeft ? 'HP is 0!' : 'Session complete!';
    body = boss.name;
  } else if (state.rest?.endsAt) {
    wait = state.rest.endsAt - Date.now();
    title = 'Break over!';
    body = 'Ready for the next round?';
  }
  if (wait !== null) alarm = setTimeout(tick, Math.max(0, wait) + 50);
  setNativeAlarm(wait === null ? null : Date.now() + Math.max(1000, wait), title, body);
}

function alertUser(title, body) {
  announce(`${title} ${body}`);
  // In the Android app the scheduled notification already makes the sound
  if (isNativeApp() && nativeAlertsAllowed) return;
  if (state.settings.sound) playChime();
  showSystemNotification(title, body);
}

// Runs every second, and whenever the tab becomes visible again
function tick() {
  const timer = state.timer;
  if (timer) {
    const boss = findBoss(timer.bossId);
    // Remember this before the Pause/Stop buttons get hidden
    const hadFocus = Boolean(cards.get(boss.id)?.contains(document.activeElement));
    const result = applyTimer(Date.now());
    if (result === 'complete') {
      // Offer a break after a full session, not after a first strike
      if (timer.durationMs === FOCUS_MINUTES * MINUTE) state.rest = { endsAt: null };
      alertUser('Session complete!', `Good work on "${boss.name}".`);
    }
    saveState();
    if (result === 'defeated') {
      alertUser('HP is 0!', `"${boss.name}" is ready to be defeated.`);
      renderArena(Date.now());
      openDefeat(boss.id);
    }
    renderArena(Date.now());
    if (result && hadFocus && !$('dialog[open]')) keepFocus(boss.id);
  }
  if (state.rest?.endsAt && Date.now() >= state.rest.endsAt) {
    state.rest = null;
    saveState();
    alertUser('Break over!', 'Ready for the next round?');
  }
  renderLive();
}

function openDefeat(id) {
  const boss = findBoss(id);
  if (!boss || $('dialog[open]')) return;  // the card button can reopen it later
  defeatId = id;
  $('#defeat-name').textContent = boss.name;
  $('#defeat-ask').hidden = false;
  $('#phase-form').hidden = true;
  $('#phase-form').reset();
  $('#phase-form .error').textContent = '';
  $('#defeat-dialog').showModal();
}

function openEdit(boss) {
  editingId = boss.id;
  const form = $('#edit-form');
  form.elements.name.value = boss.name;
  form.elements.hours.value = Number((maxHp(boss) / 60).toFixed(4));
  form.elements.deadline.value = toInputValue(boss.deadline);
  clearErrors(form);
  $('#edit-dialog').showModal();
}

// Shared by the add and edit forms. Returns null if something is wrong.
// oldDeadline lets you rename an overdue boss without changing its date.
function readBossForm(form, oldDeadline = null) {
  const name = form.elements.name.value.trim();
  const hoursText = form.elements.hours.value;
  const deadlineText = form.elements.deadline.value;
  const unchanged = oldDeadline !== null && deadlineText === toInputValue(oldDeadline);
  const deadline = unchanged ? oldDeadline : new Date(deadlineText).getTime();

  let error = '';
  let field = null;  // which input is wrong
  if (!name) [error, field] = ['Please enter a task name.', 'name'];
  else if (checkHours(hoursText)) [error, field] = [checkHours(hoursText), 'hours'];
  else if (!Number.isFinite(deadline)) [error, field] = ['Please choose a deadline date and time.', 'deadline'];
  else if (!unchanged && deadline <= Date.now()) [error, field] = ['The deadline must be in the future.', 'deadline'];

  clearErrors(form);
  form.querySelector('.error').textContent = error;
  if (field) {
    form.elements[field].setAttribute('aria-invalid', 'true');
    form.elements[field].focus();
  }
  return error ? null : { name, minutes: hoursToMinutes(Number(hoursText)), deadline };
}

function handleCardAction(action, id) {
  // Count time up to this exact moment before changing anything
  tick();
  const boss = findBoss(id);
  if (!boss || boss.defeatedAt !== null) return;

  switch (action) {
    case 'start':
      startTimer(id, FOCUS_MINUTES);
      break;
    case 'strike':
      startTimer(id, STRIKE_MINUTES);
      break;
    case 'pause':
      togglePause();
      break;
    case 'stop':
      state.timer = null;  // tick() above already counted the time
      announce(`Timer stopped on "${boss.name}".`);
      break;
    case 'confirm':
      openDefeat(id);
      return;
    case 'finish':
      if (!confirm(`Mark "${boss.name}" as done with ${hpLeft(boss)} HP left?`)) return;
      {
        // Nothing timed yet? Then there is nothing to ask about
        const tracked = totalFocusedMs(boss) > 0 && confirm('Did you do ALL the work with the timer running?\n\n' +
          'OK = yes, use it to improve your estimates\nCancel = no, some work was not timed');
        applyTimer(Date.now());  // count the time spent on the questions above
        markDefeated(boss, tracked);
      }
      showVictory();
      announce(`"${boss.name}" moved to the Trophy Room.`);
      break;
    case 'edit':
      openEdit(boss);
      return;
    case 'delete':
      if (!confirm(`Delete "${boss.name}"? This cannot be undone.`)) return;
      deleteBoss(id);
      announce('Boss deleted.');
      break;
  }
  commit();
  keepFocus(id);
}

// If the button you pressed disappeared, focus a nearby one instead
function keepFocus(id) {
  const el = document.activeElement;
  if (el && el !== document.body && el.isConnected && !el.closest('[hidden]') && !el.disabled) return;
  const card = cards.get(id);
  const buttons = card ? [...card.querySelectorAll('.main-actions button, .card-foot > button')] : [];
  const next = buttons.find((b) => !b.hidden) || card?.querySelector('summary') || $('#tab-arena');
  next.focus();
}

function showView(name) {
  for (const view of ['arena', 'trophies', 'settings']) {
    $(`#view-${view}`).hidden = view !== name;
    $(`#tab-${view}`).setAttribute('aria-pressed', String(view === name));
  }
}

function exportBackup() {
  if (isNativeApp()) {
    shareBackup(`bossfight-backup-${dayKey(Date.now())}.json`, JSON.stringify(state, null, 2))
      .catch(() => announce('Backup was not shared.'));
    return;
  }
  const file = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `bossfight-backup-${dayKey(Date.now())}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  announce('Backup exported.');
}

async function importBackup(file) {
  let parsed = null;
  try {
    parsed = parseData(await file.text());
  } catch { /* unreadable file */ }
  if (!parsed) {
    announce('That file is not a Boss Fight backup. Nothing was changed.');
    return;
  }
  const count = parsed.state.bosses.length;
  const note = parsed.skipped ? ` ${parsed.skipped} damaged entries will be skipped.` : '';
  if (!confirm(`Replace everything here with the backup (${count} bosses and trophies)?${note}`)) return;
  backUp(JSON.stringify(state));
  state = parsed.state;
  state.timer = null;  // an old running timer should not deal damage now
  state.rest = null;
  commit();
  announce('Backup imported.');
}

function bindSettings() {
  $('#sound-toggle').addEventListener('change', (event) => {
    state.settings.sound = event.target.checked;
    saveState();
    scheduleAlarm();
  });
  $('#sound-test').addEventListener('click', () => {
    unlockAudio();
    setTimeout(playChime, 50);
  });
  $('#notify-enable').addEventListener('click', async () => {
    try {
      if (isNativeApp()) await plugin('LocalNotifications').requestPermissions();
      else await Notification.requestPermission();
    } catch { /* ignore */ }
    renderSettings();
  });
  $('#export').addEventListener('click', exportBackup);
  $('#import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', (event) => {
    const [file] = event.target.files;
    event.target.value = '';  // lets you choose the same file again
    if (file) importBackup(file);
  });
}

function bindEvents() {
  $('#tab-arena').addEventListener('click', () => showView('arena'));
  $('#tab-trophies').addEventListener('click', () => showView('trophies'));
  $('#tab-settings').addEventListener('click', () => { renderSettings(); showView('settings'); });

  $('#trophy-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-trophy]');
    const boss = button && findBoss(button.dataset.id);
    if (!boss) return;
    if (button.dataset.trophy === 'restore') {
      restoreBoss(boss);
      announce(`"${boss.name}" is back in the arena.`);
    } else {
      if (!confirm(`Delete the trophy "${boss.name}"? This cannot be undone. Your XP stays.`)) return;
      deleteBoss(boss.id);
      announce('Trophy deleted.');
    }
    commit();
    $('#tab-trophies').focus();
  });

  $('#rest-start').addEventListener('click', () => {
    state.rest = { endsAt: Date.now() + BREAK_MINUTES * MINUTE };
    commit();
    $('#rest-end').focus();
  });
  $('#rest-end').addEventListener('click', () => {
    state.rest = null;
    commit();
    $('#tab-arena').focus();
  });

  $('#add-hours').addEventListener('input', renderEstimateHint);
  bindSettings();

  $('#add-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = readBossForm(event.target);
    if (!data) return;
    addBoss(data.name, data.minutes, data.deadline);
    const id = state.bosses[state.bosses.length - 1].id;
    event.target.reset();
    $('#estimate-hint').hidden = true;
    formOpen = false;
    commit();
    announce(`Boss "${data.name}" has appeared!`);
    keepFocus(id);
  });

  $('#new-boss').addEventListener('click', () => {
    setFormOpen(!formOpen);
    if (formOpen) $('#add-name').focus();
  });
  $('#add-cancel').addEventListener('click', closeAddForm);
  $('#add-form').addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('#add-cancel').hidden) closeAddForm();
  });

  // Quick-pick buttons just fill in the inputs, which you can still edit
  $('#add-form').addEventListener('click', (event) => {
    const { hours, days } = event.target.dataset;
    const form = $('#add-form');
    if (hours) {
      form.elements.hours.value = hours;
      renderEstimateHint();
    }
    if (days) {
      const date = new Date();
      date.setDate(date.getDate() + Number(days));
      date.setHours(23, 59, 0, 0);
      form.elements.deadline.value = toInputValue(date.getTime());
    }
  });

  // One listener handles the buttons on every card ("event delegation")
  $('#boss-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    handleCardAction(button.dataset.action, button.closest('.card').dataset.id);
  });

  $('#edit-form').addEventListener('submit', (event) => {
    event.preventDefault();
    tick();
    const boss = findBoss(editingId);
    if (!boss) { $('#edit-dialog').close(); return; }
    const data = readBossForm(event.target, boss.deadline);
    if (!data) return;
    editBoss(boss, data.name, data.minutes, data.deadline);
    $('#edit-dialog').close();
    commit();
    // A smaller estimate can bring HP to 0
    if (hpLeft(boss) === 0) {
      if (state.timer && state.timer.bossId === boss.id) { state.timer = null; commit(); }
      openDefeat(boss.id);
    }
  });

  $('#defeat-yes').addEventListener('click', () => {
    const boss = findBoss(defeatId);
    $('#defeat-dialog').close();
    if (!boss) return;
    markDefeated(boss, true);  // HP reached 0, so the work was timed
    commit();
    showVictory();
    announce(`Victory! "${boss.name}" is in the Trophy Room.`);
    $('#tab-trophies').focus();
  });

  $('#defeat-no').addEventListener('click', () => {
    $('#defeat-ask').hidden = true;
    $('#phase-form').hidden = false;
    $('#phase-hours').focus();
  });

  $('#phase-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = event.target.elements.hours.value;
    const error = checkHours(text);
    event.target.querySelector('.error').textContent = error;
    if (error) return;
    const boss = findBoss(defeatId);
    $('#defeat-dialog').close();
    if (!boss || hpLeft(boss) > 0) return;  // already handled in another tab
    startNewPhase(boss, hoursToMinutes(Number(text)));
    commit();
    announce(`"${boss.name}" entered phase ${boss.phases.length}!`);
    keepFocus(boss.id);
  });

  for (const button of document.querySelectorAll('[data-close]')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });

  // Another tab changed the data: reload it so we don't overwrite it
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    state = loadState().state;
    render();
  });
}

function init() {
  const loaded = loadState();
  state = loaded.state;
  showNotice(loaded.warning);
  bindEvents();
  render();
  tick();  // counts any time that passed while the page was closed
  scheduleAlarm();
  setInterval(tick, 1000);
  initCloud();
  initNative().catch(() => {});
}

// Offline support, registered first so it does not depend on the rest of
// the app. Not available when opening the file directly.
if (!isNativeApp() && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
