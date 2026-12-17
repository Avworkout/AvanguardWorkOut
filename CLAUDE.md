# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Avanguard is a personal-trainer workout system made of two separate PWAs that share one Supabase database:

- `admin/`: the trainer (PT) dashboard: clients, workout plans, exercise library, shift calendar, tasks.
- `client/`: the athlete app: reads the plan, logs sets, body weight and exercise feedback, works offline.

UI text, API error messages and code comments are in Italian. Keep new ones in Italian.

## Commands

There is no `package.json`, build step, linter or test suite. The code is vanilla JS served as is, with zero npm dependencies (Node 18+ native `fetch`). Keep it that way unless asked otherwise.

- Syntax check one file: `node --check admin/api/plans.js`
- Local run: the `api/` folders are Vercel serverless functions, so run `vercel dev` from inside `admin/` or `client/` (each is its own app root). A plain static server serves the UI but every `/api/*` call fails.

Environment variables (not in the repo):

| Variable | Used by |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CODE_HASH_PEPPER` | both apps; the pepper must be identical |
| `GEMINI_API_KEY`, `GEMINI_MODEL` (optional) | `admin/api/parse-pdf.js` |
| `COACH_DEFAULT_NAME` (optional) | `client/api/sync.js` |

## Architecture

### Backend and auth

- The browser never talks to Supabase directly. Each function calls the PostgREST endpoint with the service-role key, so **tenant isolation lives entirely in the query strings**: every admin query must filter by `trainer_id`, every client query by the `client_id` resolved from the sync code.
- Auth is code-based. Trainers send `x-admin-code`, athletes send `x-sync-key`. Only the HMAC-SHA256 of the code is stored. Trainer rows are created by hand in the database; there is no signup.
- The database schema is not in the repo. Tables in use: `trainers`, `clients`, `workout_plans`, `client_progress`, `exercise_feedback`, `custom_exercises`, `plan_templates`, `shift_templates`, `shift_entries`, `trainer_tasks`. Infer columns from the `select=` lists, and tell the user when a change needs a schema change.
- Admin functions share `admin/api/_lib/` (`db.js`: Supabase request, body parsing, rate limit, date helpers; `crypto.js`: hashing, `authenticateTrainer`). `client/api/sync.js` is self-contained and **duplicates** that logic, so changes to hashing or Supabase headers must be made in both places.
- `sanitizeDaysJson` and `sanitizeClientNotes` are also duplicated between `admin/api/plans.js` and `admin/api/templates.js`.

### Data ownership (the core rule of client sync)

- **The PT owns** `workout_plans` (and coach branding). `client/api/sync.js` only reads it, and the client always overwrites its local copy (`applyPtOwnedState`).
- **The athlete owns** `client_progress` and `exercise_feedback`. Conflicts are resolved by the `progressUpdatedAt` millisecond timestamp plus a local dirty flag (`syncWithCloud` in `client/js/sync.js`).
- Each active plan appears in the client as a "user": `appState.users[].id` is the plan id. Log keys are `w{week}_{planId}_{dayId}_{exerciseId}`, so **regenerating day or exercise ids when editing a plan orphans the athlete's history**. Week 0 is a valid week.
- A 401 from `/api/sync` means the code was revoked: the client wipes its local state.

A new athlete-owned field has to be added along the whole path: `appState` / `createBlankAppState` / merge functions (`client/js/state.js`), `buildClientPushPayload` (`client/js/sync.js`), and both the GET builder and the POST upsert in `client/api/sync.js`.

### Plan data contract

`days_json` (days → exercises, with per-week `progression` and `restsByWeek`) is written by `admin/js/plan-editor.js` and by the AI import in `admin/api/parse-pdf.js`, and read by `client/js/parser.js` and `workout.js`. A shape change touches all of them. Plans span 1–12 weeks.

A client can have several active plans at once. When a new one is activated, older ones get `(terminata)` appended to the title but stay active.

### Frontend

- Native ES modules, entry point `js/main.js` in both apps.
- To avoid circular imports, modules call each other through a hook registry filled in `main.js` (`adminHooks` / `registerAdminHooks`, `hooks` / `registerHooks`).
- The client uses inline `onclick` in HTML, so those functions must be listed in the `Object.assign(window, …)` block in `client/js/main.js`. Admin relies on delegated events and `data-*` attributes.
- Global state is `adminState` (`admin/js/state.js`) and `appState` (`client/js/state.js`, persisted to `localStorage`).
- The client uses the Tailwind CDN plus its own CSS; admin uses only its own CSS.
- The inline script in `client/index.html` repeats part of the `THEMES` colors from `client/js/config.js` to avoid a flash on load. Update both.
- `admin/data/exercises-base.json` is the built-in exercise library, merged at runtime with the trainers' `custom_exercises`.

### Service workers

Both apps serve local assets cache-first with background refresh. After changing any front-end file, **bump `CACHE_NAME`** in that app's `sw.js`, and add new files to `CORE_ASSETS`, or installed PWAs keep running old code.
