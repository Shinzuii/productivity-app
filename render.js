'use strict';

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

// Rebuilt only when the parts change, so typing and focus are kept
function renderParts(card, boss) {
  const parts = boss.parts || [];
  const signature = JSON.stringify(parts);
  if (card.dataset.parts === signature) return;
  card.dataset.parts = signature;
  card.querySelector('.parts-summary').textContent =
    parts.length ? `Parts (${parts.filter((p) => p.done).length}/${parts.length})` : 'Break into parts';
  const items = parts.map((part) => {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = part.done;
    box.dataset.part = part.id;
    const text = document.createElement('span');
    text.textContent = part.text;
    label.append(box, text);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.action = 'remove-part';
    remove.dataset.partId = part.id;
    remove.textContent = '✖';
    remove.setAttribute('aria-label', `Remove part ${part.text}`);
    li.append(label, remove);
    return li;
  });
  card.querySelector('.parts-list').replaceChildren(...items);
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
  const stage = powerStage(boss, now);
  card.dataset.stage = stage ? stage.id : '';
  q('.tier').textContent = [bossTier(boss), boss.subject, stage?.label, boss.repeatWeekly ? '🔁 Weekly' : '']
    .filter(Boolean).join(' · ');
  renderParts(card, boss);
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
  q('[data-action="start"]').textContent = `Start focus (${state.settings.focusMinutes} min)`;
  q('[data-action="strike"]').textContent = `First strike (${state.settings.strikeMinutes} min)`;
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

// Keeps the subject menu up to date and returns the chosen subject
function renderFilter() {
  const names = subjects();
  const select = $('#filter-subject');
  const signature = JSON.stringify(names);
  if (select.dataset.names !== signature) {
    const chosen = select.value;
    select.dataset.names = signature;
    select.replaceChildren(new Option('All subjects', ''), ...names.map((n) => new Option(n, n)));
    select.value = names.includes(chosen) ? chosen : '';
    $('#subject-list').replaceChildren(...names.map((n) => new Option(n, n)));
  }
  $('#filter').hidden = names.length === 0;
  return select.value;
}

function renderStats() {
  const stats = weeklyStats(Date.now());
  $('#week-summary').textContent = `${formatDuration(stats.total)} focused · ${stats.defeated} defeated, ` +
    `${stats.onTime} on time`;
  const most = Math.max(...stats.days.map((d) => d.ms), 1);
  $('#week-bars').replaceChildren(...stats.days.map((day) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = day.label;
    const bar = document.createElement('span');
    bar.className = 'week-bar';
    bar.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--size', day.ms / most);
    const value = document.createElement('span');
    value.textContent = formatDuration(day.ms);
    li.append(label, bar, value);
    return li;
  }));

  const list = achievements();
  $('#achievement-count').textContent = `(${list.filter((a) => a.earned).length}/${list.length})`;
  $('#achievement-list').replaceChildren(...list.map((a) => {
    const li = document.createElement('li');
    li.textContent = `${a.earned ? a.icon : '🔒'} ${a.name}: ${a.how}${a.earned ? ' ✔' : ''}`;
    li.classList.toggle('locked', !a.earned);
    return li;
  }));
}

function renderThemes() {
  const { level } = levelInfo();
  const select = $('#theme-select');
  select.replaceChildren(...THEMES.map((t) => {
    const option = new Option(level >= t.level ? t.name : `${t.name} (level ${t.level})`, t.id);
    option.disabled = level < t.level;
    return option;
  }));
  applyTheme();
  select.value = document.body.dataset.theme;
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

  const filter = renderFilter();
  active.forEach((boss, index) => {
    if (!cards.has(boss.id)) cards.set(boss.id, createCard(boss));
    const card = cards.get(boss.id);
    updateCard(card, boss, now);
    // The boss with the timer is never filtered away
    card.hidden = Boolean(filter) && boss.subject !== filter && !isFighting(boss);
    // Only move a card if it is out of order
    if (list.children[index] !== card) list.insertBefore(card, list.children[index] || null);
  });

  $('#filter-empty').hidden = !filter || active.length === 0 || active.some((b) => !cards.get(b.id).hidden);

  // At-a-glance counts so you know how the arena looks before scrolling
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const dueToday = active.filter((b) => b.deadline > now && b.deadline <= endOfDay.getTime()).length;
  const atRisk = active.filter((b) => ['danger', 'overdue'].includes(bossStatus(b, now))).length;
  $('#arena-summary').hidden = active.length === 0;
  $('#summary-active').textContent = active.length;
  $('#summary-today').textContent = dueToday;
  $('#summary-risk').textContent = atRisk;
  $('#summary-risk').parentElement.classList.toggle('is-risk', atRisk > 0);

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
  $('#rest-start').textContent = `Start ${state.settings.breakMinutes}-min break`;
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
  $('#reminder-toggle').checked = state.settings.reminders;
  const hasCopy = savedCopy() !== null;
  $('#restore-backup').hidden = !hasCopy;
  $('#restore-hint').hidden = !hasCopy;
  for (const input of document.querySelectorAll('[data-length]')) {
    if (input !== document.activeElement) input.value = state.settings[input.dataset.length];
  }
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
  renderStats();
  renderThemes();
  updateWidget();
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
