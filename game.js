'use strict';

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
// Returns next week's copy for a repeating boss, otherwise null
function markDefeated(boss, tracked) {
  if (state.timer && state.timer.bossId === boss.id) state.timer = null;
  boss.defeatedAt = Date.now();
  boss.tracked = tracked;
  return spawnRepeat(boss);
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

function startTimer(bossId, kind) {
  if (state.timer) return;  // only one timer at a time
  state.rest = null;        // fighting again ends the break
  state.timer = {
    bossId,
    kind,                     // 'focus' or 'strike'
    durationMs: (kind === 'strike' ? state.settings.strikeMinutes : state.settings.focusMinutes) * MINUTE,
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

/* ---------- Deadline reminders ---------- */
const REMINDER_HOURS = [24, 1];

// Reminders still ahead of, or due for, this boss. A reminder only
// counts if the boss existed before that moment, so a task added 2 hours
// before its deadline does not instantly warn about "1 day left".
function remindersFor(boss) {
  return REMINDER_HOURS
    .map((hours) => ({
      hours,
      at: boss.deadline - hours * HOUR,
      key: `${boss.deadline}:${hours}`,   // changes if you move the deadline
    }))
    .filter((r) => boss.createdAt < r.at && !(boss.reminded || []).includes(r.key));
}

// Marks due reminders as sent and returns the most urgent one per boss
function takeDueReminders(now) {
  if (!state.settings.reminders) return [];
  const due = [];
  for (const boss of state.bosses) {
    if (boss.defeatedAt !== null) continue;
    const ready = remindersFor(boss).filter((r) => r.at <= now);
    if (!ready.length) continue;
    boss.reminded = [...(boss.reminded || []), ...ready.map((r) => r.key)];
    if (boss.deadline > now) due.push({ boss, hours: Math.min(...ready.map((r) => r.hours)) });
  }
  return due;
}

const reminderText = (hours) => (hours >= 24 ? '1 day left!' : '1 hour left!');
