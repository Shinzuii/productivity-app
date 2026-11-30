# ⚔️ Boss Fight

A to-do web app where every task with a deadline is a boss. Focus on the task to deal damage, and defeat the boss before time runs out.

Built with plain HTML, CSS and JavaScript. No frameworks, libraries or build step.

## Features

- **Summon a boss** with a task name, estimated hours and a deadline. Quick picks fill in common values.
- **HP and countdown:** max HP is the estimate in minutes, and each card counts down to its deadline.
- **Focus timer:** 25 minutes, with pause and stop. Each full focused minute deals 1 damage. Only one timer runs at a time.
- **First strike:** a 5-minute session to make starting easier.
- **Phase 2:** at 0 HP the app asks if the task is really done. If not, add more hours as new HP.
- **Finish early** when a task is done before its HP runs out.
- **Warnings:** a card shows *Danger* when the work left is more than 4 focus hours per day remaining, and *Overdue* after the deadline.
- **Trophy room:** estimated time, focused time and date defeated for each finished boss.
- **Edit and delete**, with a confirmation before deleting.

## Run it

1. Clone the repository:
   ```bash
   git clone https://github.com/Shinzuii/productivity-app.git
   ```
2. Open `index.html` in a modern browser.

No installation or server is needed.

## How to play

1. Add a boss. If you already have one, press **+ New boss** first.
2. Press **First strike** or **Start focus**.
3. Work on the task while the timer runs.
4. When HP reaches 0, confirm the task is done to move the boss to the trophy room.

The timer keeps counting if you close the page, up to the end of the current session. Press **Pause** if you step away.

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, forms, card template and dialogs |
| `style.css` | Retro theme, responsive layout and animations |
| `app.js` | Constants, storage, game rules, timer, rendering and events |

## Settings

Edit the constants at the top of `app.js`:

| Constant | Default | Meaning |
| --- | --- | --- |
| `FOCUS_HOURS_PER_DAY` | `4` | Focus hours per day used for the danger warning |
| `FOCUS_MINUTES` | `25` | Length of a focus session |
| `STRIKE_MINUTES` | `5` | Length of a first strike |
| `MAX_HOURS` | `1000` | Largest estimate you can enter |

## How it works

- **Timer:** it stores timestamps instead of counting ticks, so it stays accurate in background tabs and survives a refresh.
- **Saving:** data is kept in your browser's `localStorage` under `bossfight.v1`. It does not sync between browsers or devices, and clearing site data erases it.
- **Damaged data:** the app shows a warning instead of crashing, and attempts to save a backup under `bossfight.backup`.

## Not included yet

- Accounts or a backend
- Learning from past estimates (estimated and focused time are already saved for this)
