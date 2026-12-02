'use strict';
/* =========================================================
   EXTRAS: subtasks, weekly repeats, subjects, weekly stats,
   boss power-ups, achievements and themes.
   ========================================================= */
const MAX_PARTS = 30;
const THEMES = [
  { id: 'classic', name: 'Classic', level: 1 },
  { id: 'forest', name: 'Forest', level: 3 },
  { id: 'ember', name: 'Ember', level: 5 },
  { id: 'ice', name: 'Ice', level: 8 },
];

const newId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Subtasks ("boss parts") ---------- */
// A checklist only: HP still comes from focused time
const isValidPart = (p) => Boolean(p) && typeof p.id === 'string' &&
  typeof p.text === 'string' && typeof p.done === 'boolean';

function addPart(boss, text) {
  boss.parts = boss.parts || [];
  if (text && boss.parts.length < MAX_PARTS) boss.parts.push({ id: newId('p_'), text, done: false });
}

/* ---------- Weekly repeat ---------- */
// When a repeating boss is defeated, next week's copy appears
function spawnRepeat(boss) {
  if (!boss.repeatWeekly || boss.spawned) return null;
  boss.spawned = true;                       // never spawn twice from one boss
  // The copy's id comes from its parent ("b_x" -> "b_x+1" -> "b_x+2"), so
  // two devices that both defeat this boss make the SAME copy and sync
  // merges them into one instead of keeping two.
  const [root, generation = '0'] = boss.id.split('+');
  const id = `${root}+${Number(generation) + 1}`;
  if (state.bosses.some((b) => b.id === id)) return null;
  const next = new Date(boss.deadline);
  do { next.setDate(next.getDate() + 7); } while (next.getTime() <= Date.now());
  const copy = {
    id,
    name: boss.name,
    createdAt: Date.now(),
    deadline: next.getTime(),
    originalEstimateMinutes: boss.originalEstimateMinutes,
    phases: [{ estimatedMinutes: boss.originalEstimateMinutes, focusedMs: 0 }],
    defeatedAt: null,
    repeatWeekly: true,
    subject: boss.subject || '',
    parts: (boss.parts || []).map((p) => ({ id: newId('p_'), text: p.text, done: false })),
  };
  state.bosses.push(copy);
  return copy;
}

/* ---------- Subjects ---------- */
const subjects = () => [...new Set(state.bosses.map((b) => b.subject).filter(Boolean))].sort();

/* ---------- Weekly stats ---------- */
function weeklyStats(now) {
  const days = [];
  for (let back = 6; back >= 0; back -= 1) {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - back);
    days.push({ label: date.toLocaleDateString([], { weekday: 'short' }), ms: state.days[dayKey(date.getTime())] || 0 });
  }
  const weekAgo = new Date(now);
  weekAgo.setHours(0, 0, 0, 0);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const defeated = state.bosses.filter((b) => b.defeatedAt !== null && b.defeatedAt >= weekAgo.getTime());
  return {
    days,
    total: days.reduce((sum, d) => sum + d.ms, 0),
    defeated: defeated.length,
    onTime: defeated.filter((b) => b.defeatedAt <= b.deadline).length,
  };
}

/* ---------- Power-ups: bosses get stronger-looking near the deadline ---------- */
function powerStage(boss, now) {
  const left = boss.deadline - now;
  if (left <= 0) return null;                // "Overdue" already covers this
  if (left <= DAY) return { id: 'enraged', label: '🔥 Enraged' };
  if (left <= 3 * DAY) return { id: 'charging', label: '⚡ Powering up' };
  return null;
}

/* ---------- Achievements (worked out from your data) ---------- */
function longestStreak() {
  const keys = Object.keys(state.days).filter((k) => state.days[k] >= STREAK_MINUTES * MINUTE).sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const key of keys) {
    const day = Date.parse(`${key}T12:00:00Z`);
    run = previous !== null && day - previous === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

function achievements() {
  const wins = state.bosses.filter((b) => b.defeatedAt !== null);
  const onTime = wins.filter((b) => b.defeatedAt <= b.deadline);
  const best = longestStreak();
  return [
    ['🥇', 'First blood', 'Defeat your first boss', wins.length >= 1],
    ['👑', 'Giant slayer', 'Defeat a raid boss on time', onTime.some((b) => totalEstimatedMinutes(b) > 240)],
    ['🐦', 'Early bird', 'Defeat a boss a day early', wins.some((b) => b.deadline - b.defeatedAt >= DAY)],
    ['🔥', 'On a roll', 'Reach a 3-day streak', best >= 3],
    ['🌋', 'Unstoppable', 'Reach a 7-day streak', best >= 7],
    ['⭐', 'Veteran', 'Reach level 5', levelInfo().level >= 5],
  ].map(([icon, name, how, earned]) => ({ icon, name, how, earned }));
}

/* ---------- Themes: cosmetic rewards for levelling up ---------- */
function applyTheme() {
  const chosen = THEMES.find((t) => t.id === state.settings.theme);
  const unlocked = chosen && levelInfo().level >= chosen.level;
  document.body.dataset.theme = unlocked ? chosen.id : 'classic';
}
