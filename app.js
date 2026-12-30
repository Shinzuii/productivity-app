'use strict';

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

// Keeps the last deleted boss for a few seconds
let removed = null;
let removedTimer = null;
let undoTimeout = null;

function removeWithUndo(id) {
  // Deleting the boss you are focusing stops its timer, but keep the time
  // already done so Undo can bring the timer back in a paused state.
  const active = state.timer && state.timer.bossId === id
    ? { ...state.timer, accumulatedMs: elapsedMs(state.timer, Date.now()), startedAt: null }
    : null;
  removed = findBoss(id);
  removedTimer = active;
  deleteBoss(id);
  $('#undo-text').textContent = `Deleted "${removed.name}".`;
  $('#undo').hidden = false;
  clearTimeout(undoTimeout);
  undoTimeout = setTimeout(() => {
    $('#undo').hidden = true;
    removed = null;
    removedTimer = null;
  }, 10000);
}

function undoDelete() {
  if (!removed || findBoss(removed.id)) return;
  state.bosses.push(removed);
  const restoredTimer = removedTimer && !state.timer ? removedTimer : null;
  if (restoredTimer) state.timer = restoredTimer;
  announce(restoredTimer
    ? `"${removed.name}" is back. Its timer is paused where you left it.`
    : `"${removed.name}" is back.`);
  removed = null;
  removedTimer = null;
  clearTimeout(undoTimeout);
  $('#undo').hidden = true;
  commit();
}

function clearErrors(form) {
  form.querySelector('.error').textContent = '';
  for (const input of form.querySelectorAll('input')) input.removeAttribute('aria-invalid');
}

function commit() {
  saveState();
  render();
  scheduleAlarm();
  scheduleReminders();
  scheduleSync();
}

// Android shows reminders even when the app is closed
function scheduleReminders() {
  setNativeReminders(state.bosses, state.settings.reminders);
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
  setNativeTimerControls();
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
      if (timer.kind !== 'strike') state.rest = { endsAt: null };
      alertUser('Session complete!', `Good work on "${boss.name}".`);
    }
    saveState();
    if (result === 'defeated') {
      alertUser('HP is 0!', `"${boss.name}" is ready to be defeated.`);
      renderArena(Date.now());
      openDefeat(boss.id);
    }
    if (result) setNativeTimerControls();
    renderArena(Date.now());
    if (result && hadFocus && !$('dialog[open]')) keepFocus(boss.id);
  }
  if (state.rest?.endsAt && Date.now() >= state.rest.endsAt) {
    state.rest = null;
    saveState();
    alertUser('Break over!', 'Ready for the next round?');
  }
  const due = takeDueReminders(Date.now());
  if (due.length) {
    saveState();
    // The Android app already has these scheduled
    if (!(isNativeApp() && nativeAlertsAllowed)) {
      for (const { boss, hours } of due) alertUser(reminderText(hours), `"${boss.name}" is due soon.`);
    }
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
  form.elements.subject.value = boss.subject || '';
  form.elements.repeat.checked = Boolean(boss.repeatWeekly);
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
  return error ? null : {
    name,
    minutes: hoursToMinutes(Number(hoursText)),
    deadline,
    subject: form.elements.subject.value.trim(),
    repeatWeekly: form.elements.repeat.checked,
  };
}

function removePart(bossId, partId) {
  const boss = findBoss(bossId);
  if (!boss) return;
  boss.parts = (boss.parts || []).filter((p) => p.id !== partId);
  commit();
  cards.get(bossId).querySelector('.part-input').focus();
}

function handleCardAction(action, id) {
  // Count time up to this exact moment before changing anything
  tick();
  const boss = findBoss(id);
  if (!boss || boss.defeatedAt !== null) return;

  switch (action) {
    case 'start':
      startTimer(id, 'focus');
      break;
    case 'strike':
      startTimer(id, 'strike');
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
    case 'add-part': {
      const input = cards.get(id).querySelector('.part-input');
      addPart(boss, input.value.trim());
      input.value = '';
      commit();
      input.focus();
      return;
    }
    case 'edit':
      openEdit(boss);
      return;
    case 'delete':
      if (!confirm(`Delete "${boss.name}"?`)) return;
      removeWithUndo(id);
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

// Shared by "Import backup" (a file) and "Restore saved copy" (kept by the app)
function replaceWithBackup(text, done) {
  const parsed = parseData(text);
  if (!parsed) {
    announce('That is not a Boss Fight backup. Nothing was changed.');
    return;
  }
  const count = parsed.state.bosses.length;
  const note = parsed.skipped ? ` ${parsed.skipped} damaged entries will be skipped.` : '';
  if (!confirm(`Replace everything here with the backup (${count} bosses and trophies)?${note}`)) return;
  // Keep what is here now, so this can be undone with "Restore saved copy"
  if (!(state.bosses.length === 0 && state.xpMs === 0)) backUp(JSON.stringify(state));
  state = parsed.state;
  state.timer = null;  // an old running timer should not deal damage now
  state.rest = null;
  commit();
  announce(done);
}

async function importBackup(file) {
  let text = null;
  try { text = await file.text(); } catch { /* unreadable file */ }
  if (text === null) {
    announce('That file could not be read. Nothing was changed.');
    return;
  }
  replaceWithBackup(text, 'Backup imported.');
}

function restoreSavedCopy() {
  const text = savedCopy();
  if (text === null) {
    announce('There is no saved copy.');
    return;
  }
  replaceWithBackup(text, 'Saved copy restored.');
  renderSettings();
}

function bindSettings() {
  $('#sound-toggle').addEventListener('change', (event) => {
    state.settings.sound = event.target.checked;
    saveState();
    scheduleAlarm();
  });
  $('#reminder-toggle').addEventListener('change', (event) => {
    state.settings.reminders = event.target.checked;
    commit();
  });
  for (const input of document.querySelectorAll('[data-length]')) {
    input.addEventListener('change', () => {
      const minutes = Math.round(Number(input.value));
      if (isLength(minutes)) {
        state.settings[input.dataset.length] = minutes;
        commit();
        announce('Saved. Applies to the next session.');
      } else {
        announce(`Choose 1 to ${MAX_LENGTH_MINUTES} minutes.`);
      }
      input.value = state.settings[input.dataset.length];
    });
  }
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
  $('#restore-backup').addEventListener('click', restoreSavedCopy);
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
      if (!confirm(`Delete the trophy "${boss.name}"? Your XP stays.`)) return;
      removeWithUndo(boss.id);
    }
    commit();
    $('#tab-trophies').focus();
  });

  $('#rest-start').addEventListener('click', () => {
    state.rest = { endsAt: Date.now() + state.settings.breakMinutes * MINUTE };
    commit();
    $('#rest-end').focus();
  });
  $('#rest-end').addEventListener('click', () => {
    state.rest = null;
    commit();
    $('#tab-arena').focus();
  });

  $('#undo-button').addEventListener('click', undoDelete);
  $('#add-hours').addEventListener('input', renderEstimateHint);
  bindSettings();

  $('#add-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = readBossForm(event.target);
    if (!data) return;
    addBoss(data.name, data.minutes, data.deadline);
    const boss = state.bosses[state.bosses.length - 1];
    Object.assign(boss, { subject: data.subject, repeatWeekly: data.repeatWeekly });
    const id = boss.id;
    $('#filter-subject').value = '';       // make sure the new boss is visible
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
    const id = button.closest('.card').dataset.id;
    if (button.dataset.action === 'remove-part') removePart(id, button.dataset.partId);
    else handleCardAction(button.dataset.action, id);
  });

  $('#boss-list').addEventListener('change', (event) => {
    const { part } = event.target.dataset;
    if (!part) return;
    const boss = findBoss(event.target.closest('.card').dataset.id);
    const found = boss?.parts?.find((p) => p.id === part);
    if (!found) return;
    found.done = event.target.checked;
    commit();
    cards.get(boss.id).querySelector(`[data-part="${CSS.escape(part)}"]`)?.focus();
  });
  // Enter in the "new part" box adds it
  $('#boss-list').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.classList.contains('part-input')) return;
    event.preventDefault();
    handleCardAction('add-part', event.target.closest('.card').dataset.id);
  });

  $('#filter-subject').addEventListener('change', () => renderArena(Date.now()));
  $('#theme-select').addEventListener('change', (event) => {
    state.settings.theme = event.target.value;
    commit();
  });

  $('#edit-form').addEventListener('submit', (event) => {
    event.preventDefault();
    tick();
    const boss = findBoss(editingId);
    if (!boss) { $('#edit-dialog').close(); return; }
    const data = readBossForm(event.target, boss.deadline);
    if (!data) return;
    editBoss(boss, data.name, data.minutes, data.deadline);
    Object.assign(boss, { subject: data.subject, repeatWeekly: data.repeatWeekly });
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
  scheduleReminders();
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
