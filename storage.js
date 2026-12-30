'use strict';

/* =========================================================
   1. CONSTANTS (safe to edit)
   ========================================================= */
const FOCUS_HOURS_PER_DAY = 4;   // used by the danger warning
const FOCUS_MINUTES = 25;        // these three are defaults; change them in Settings
const STRIKE_MINUTES = 5;
const BREAK_MINUTES = 5;
const MAX_LENGTH_MINUTES = 180;  // longest session or break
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
    settings: {
      sound: true,
      reminders: true,
      theme: 'classic',
      focusMinutes: FOCUS_MINUTES,
      strikeMinutes: STRIKE_MINUTES,
      breakMinutes: BREAK_MINUTES,
    },
  };
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isLength = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_LENGTH_MINUTES;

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
    isNumber(t.durationMs) && t.durationMs > 0 &&
    isNumber(t.creditedMs) && t.creditedMs >= 0 &&
    isNumber(t.accumulatedMs) && t.accumulatedMs >= 0 &&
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
    if (!Array.isArray(boss.reminded)) delete boss.reminded;
    if (boss.parts !== undefined) boss.parts = Array.isArray(boss.parts) ? boss.parts.filter(isValidPart) : [];
    if (typeof boss.subject !== 'string') delete boss.subject;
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
  clean.settings.reminders = data.settings?.reminders !== false;
  if (typeof data.settings?.theme === 'string') clean.settings.theme = data.settings.theme;
  for (const key of ['focusMinutes', 'strikeMinutes', 'breakMinutes']) {
    if (isLength(data.settings?.[key])) clean.settings[key] = data.settings[key];
  }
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

// The copy kept by backUp(), or null. Settings offers it as "Restore saved copy".
function savedCopy() {
  try { return localStorage.getItem(BACKUP_KEY); } catch { return null; }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showNotice('Could not save. Storage may be full or blocked.');
  }
}
