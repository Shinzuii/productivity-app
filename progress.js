'use strict';
/* =========================================================
   PROGRESS: XP, streaks, boss tiers, estimate learning and
   the daily plan. Pure calculations only (no page code), so
   each one is easy to read and test on its own.
   Loaded before app.js. These functions use the helpers and
   constants from app.js, but only after the page has started.
   ========================================================= */
const XP_PER_LEVEL = 100;       // 1 focused minute = 1 XP
const STREAK_MINUTES = 5;       // focus needed for a day to count
const MIN_TROPHIES_TO_LEARN = 3;

// A date as "2026-11-30" in local time (used as a key)
function dayKey(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Remember focused time. XP is kept separately from bosses,
// so deleting a boss or trophy never takes your XP away.
function recordFocus(boss, ms, at) {
  if (ms <= 0) return;
  const key = dayKey(at);
  state.xpMs += ms;
  state.days[key] = (state.days[key] || 0) + ms;
  if (!boss.today || boss.today.date !== key) boss.today = { date: key, ms: 0 };
  boss.today.ms += ms;
}

function levelInfo() {
  const xp = Math.floor(state.xpMs / MINUTE);
  return { level: Math.floor(xp / XP_PER_LEVEL) + 1, into: xp % XP_PER_LEVEL, total: xp };
}

// Days in a row with enough focus. Today not done yet does not
// break the streak, because the day is not over.
function streakDays(now) {
  const counts = (date) => (state.days[dayKey(date.getTime())] || 0) >= STREAK_MINUTES * MINUTE;
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);               // noon avoids clock-change surprises
  if (!counts(date)) date.setDate(date.getDate() - 1);
  let streak = 0;
  while (counts(date)) {
    streak += 1;
    date.setDate(date.getDate() - 1);
  }
  return streak;
}

function bossTier(boss) {
  const minutes = totalEstimatedMinutes(boss);
  if (minutes <= 60) return '🗡️ Minion';
  if (minutes <= 240) return '🛡️ Elite';
  return '👑 Raid boss';
}

// How long tasks really take compared with the first guess.
// Only trophies where ALL the work was timed are used: others
// would make you look faster than you are.
function estimateRatio() {
  const useful = state.bosses.filter((b) => b.defeatedAt !== null && b.tracked === true &&
                                            totalFocusedMs(b) > 0 && b.originalEstimateMinutes > 0);
  if (useful.length < MIN_TROPHIES_TO_LEARN) return { count: useful.length, ratio: null };
  const focused = useful.reduce((sum, b) => sum + totalFocusedMs(b), 0);
  const guessed = useful.reduce((sum, b) => sum + b.originalEstimateMinutes * MINUTE, 0);
  return { count: useful.length, ratio: focused / guessed };
}

// Spread each boss's remaining work over the days until its deadline
function dailyPlan(now) {
  const today = dayKey(now);
  const startOfDay = (ts) => new Date(ts).setHours(0, 0, 0, 0);

  return state.bosses
    .filter((b) => b.defeatedAt === null && hpLeft(b) > 0)
    .sort((a, b) => a.deadline - b.deadline)
    .map((boss) => {
      // Today counts as one day. Overdue work is all due today.
      const daysLeft = Math.max(1, Math.round((startOfDay(boss.deadline) - startOfDay(now)) / DAY) + 1);
      const done = boss.today && boss.today.date === today ? boss.today.ms : 0;
      // Share out what was left this morning, then subtract today's work
      const share = (workMsLeft(boss) + done) / daysLeft;
      const ms = Math.min(workMsLeft(boss), Math.max(0, share - done));
      return { boss, ms: Math.ceil(ms / MINUTE) * MINUTE };
    });
}
