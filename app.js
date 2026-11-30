'use strict';

/* =========================================================
   1. CONSTANTS (safe to edit)
   ========================================================= */
const FOCUS_HOURS_PER_DAY = 4;   // used by the danger warning
const FOCUS_MINUTES = 25;
const STRIKE_MINUTES = 5;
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
  return { version: 1, bosses: [], timer: null };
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

// Never throws. Returns { state, warning }.
function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { state: emptyState(), warning: 'Storage is blocked, so progress will not be saved.' };
  }
  if (raw === null) return { state: emptyState(), warning: '' };  // first visit

  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    // leave data as null; handled below
  }

  if (!data || data.version !== 1 || !Array.isArray(data.bosses)) {
    backUp(raw);
    return { state: emptyState(), warning: 'Saved data was damaged. Starting fresh (a backup copy was attempted).' };
  }

  // Keep the good bosses even if some are broken
  const bosses = data.bosses.filter(isValidBoss);
  const timer = isValidTimer(data.timer, bosses) ? data.timer : null;
  let warning = '';
  if (bosses.length !== data.bosses.length) {
    backUp(raw);
    warning = 'Some damaged bosses were skipped (a backup copy was attempted).';
  }
  return { state: { version: 1, bosses, timer }, warning };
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
  // "Days left" can be a fraction: 12 hours left = 0.5 days = 2 focus hours
  const focusMsAvailable = ((boss.deadline - now) / DAY) * FOCUS_HOURS_PER_DAY * HOUR;
  const workMsLeft = maxHp(boss) * MINUTE - currentPhase(boss).focusedMs;
  return workMsLeft > focusMsAvailable ? 'danger' : 'normal';
}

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

function markDefeated(boss) {
  if (state.timer && state.timer.bossId === boss.id) state.timer = null;
  boss.defeatedAt = Date.now();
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
  phase.focusedMs += Math.min(uncounted, needed);  // no overkill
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
  return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(total % 60)}s`;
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

function announce(message) {
  $('#status').textContent = message;
}

function createCard(boss) {
  const card = $('#boss-template').content.firstElementChild.cloneNode(true);
  card.dataset.id = boss.id;
  card.querySelector('.sprite').textContent = spriteFor(boss.id);
  card.addEventListener('animationend', () => card.classList.remove('hit'));
  return card;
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
  q('.phase').textContent = boss.phases.length > 1 ? `Phase ${boss.phases.length}` : '';

  // Shake only when HP drops while the SAME phase is on screen
  const previous = Number(card.dataset.hp);
  if (card.dataset.phase === String(boss.phases.length) && hp < previous) {
    card.classList.remove('hit');
    void card.offsetWidth;          // forces a reflow so the animation restarts
    card.classList.add('hit');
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
    danger: '⚠️ DANGER: not enough focus time left',
    overdue: '💀 OVERDUE',
    'defeated-pending': '🏁 HP 0: confirm your victory',
    normal: '',
  };
  card.classList.toggle('is-danger', status === 'danger');
  card.classList.toggle('is-overdue', status === 'overdue');
  card.classList.toggle('is-active', Boolean(timer));
  q('.badge').textContent = labels[status];
  q('.badge').hidden = !labels[status];

  q('.timer').hidden = !timer;
  if (timer) {
    const remaining = timer.durationMs - elapsedMs(timer, now);
    const word = timer.startedAt === null ? '⏸ Paused' : '🗡️ Focusing';
    q('.timer').textContent = `${word} ${formatClock(remaining)}`;
  }

  const done = hp === 0;
  const button = (name) => q(`[data-action="${name}"]`);
  button('start').hidden = Boolean(timer) || done;
  button('strike').hidden = Boolean(timer) || done;
  button('pause').hidden = !timer;
  button('stop').hidden = !timer;
  button('confirm').hidden = !done;
  button('finish').hidden = done;
  button('pause').textContent = timer && timer.startedAt === null ? 'Resume' : 'Pause';

  const busy = Boolean(state.timer) && !timer;  // another boss has the timer
  for (const name of ['start', 'strike']) {
    button(name).disabled = busy;
  }
  q('.busy-note').hidden = !busy || done;
}

function renderArena(now) {
  const list = $('#boss-list');
  const active = state.bosses
    .filter((b) => b.defeatedAt === null)
    .sort((a, b) => a.deadline - b.deadline);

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

  $('#empty').hidden = active.length > 0;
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
    li.append(title, details);
    return li;
  });
  $('#trophy-list').replaceChildren(...items);
}

// Full redraw: use after bosses are added, changed or removed
function render() {
  renderArena(Date.now());
  renderTrophies();
  renderTitle();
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

function commit() {
  saveState();
  render();
}

// Runs every second, and whenever the tab becomes visible again
function tick() {
  const timer = state.timer;
  if (timer) {
    const boss = findBoss(timer.bossId);
    // Remember this before the Pause/Stop buttons get hidden
    const hadFocus = Boolean(cards.get(boss.id)?.contains(document.activeElement));
    const result = applyTimer(Date.now());
    saveState();
    if (result === 'complete') announce(`Session complete on "${boss.name}". Take a break!`);
    if (result === 'defeated') {
      announce(`"${boss.name}" has 0 HP!`);
      renderArena(Date.now());
      openDefeat(boss.id);
    }
    renderArena(Date.now());
    if (result && hadFocus && !$('dialog[open]')) keepFocus(boss.id);
  }
  renderArena(Date.now());
  renderTitle();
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
  form.querySelector('.error').textContent = '';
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
  if (!name) error = 'Please enter a task name.';
  else if (checkHours(hoursText)) error = checkHours(hoursText);
  else if (!Number.isFinite(deadline)) error = 'Please choose a deadline date and time.';
  else if (!unchanged && deadline <= Date.now()) error = 'The deadline must be in the future.';

  form.querySelector('.error').textContent = error;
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
      applyTimer(Date.now());  // count the time spent on the question above
      markDefeated(boss);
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
  const next = card
    ? card.querySelector('button:not([hidden]):not([disabled])')
    : $('#tab-arena');
  next.focus();
}

function showView(name) {
  for (const view of ['arena', 'trophies']) {
    $(`#view-${view}`).hidden = view !== name;
    $(`#tab-${view}`).setAttribute('aria-pressed', String(view === name));
  }
}

function bindEvents() {
  $('#tab-arena').addEventListener('click', () => showView('arena'));
  $('#tab-trophies').addEventListener('click', () => showView('trophies'));

  $('#add-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = readBossForm(event.target);
    if (!data) return;
    addBoss(data.name, data.minutes, data.deadline);
    event.target.reset();
    commit();
    announce(`Boss "${data.name}" has appeared!`);
    $('#add-name').focus();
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
    markDefeated(boss);
    commit();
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
  setInterval(tick, 1000);
}

init();
