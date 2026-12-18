# 7s Team Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-page team manager for a 7-a-side side: squad, availability, pitch lineup, results, stats, even training teams.

**Architecture:** Pure logic in `site/logic.js` (no DOM, tested with `node --test`). `site/store.js` wraps the artifact database (`claude.use("db")`) or localStorage behind one interface. `site/app.js` renders four hash-routed views from store state. Published as an artifact from files.

**Tech Stack:** HTML, CSS, ES modules; Node 22 `node:test` for unit tests; Playwright + Chrome for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-18-7s-team-manager-design.md`

## Global Constraints
- Positions exactly `GK`, `DEF`, `MID`, `FWD`; formation `{GK:1, DEF:2, MID:3, FWD:1}`; needed players = 7.
- Rating is an integer 1–5, default 3. Points: win 3, draw 1, loss 0.
- Availability values exactly `"in"`, `"maybe"`, `"out"`; tap order unset → in → maybe → out → in.
- Dates are local `YYYY-MM-DD` strings, times `HH:MM`; never `toISOString()` for "today".
- Data from storage is text: every value joins HTML only through `escapeHtml`.
- db paths: `settings/team`, `players/<id>`, `fixtures/<id>`. Availability writes use `update` (nested merge); results and edits use `set` with a full body from the latest snapshot.
- No starter data written by the page; sample data is seeded once from outside after publish, flagged `sample: true`.

## Review Focus
1. No keeper marked In → the lineup still puts someone in goal, flagged out of position (Task 2 test `lineup puts someone in goal when no GK is in`).
2. Fewer than 7 In → empty spots shown, headcount says how many short, nothing crashes (Task 2 test `lineup leaves null slots when short`).
3. A player removed after scoring → old results and stats skip the unknown id (Task 3 test `stats ignore players no longer in the squad`).
4. Scores typed as text, blank or negative, or more scorers than goals → refused with a plain message (Task 1 tests on `cleanResult`).
5. Names containing `<`, `&` or quotes → shown as text (Task 1 test `escapeHtml escapes markup characters`).

---

### Task 1: Validation helpers

**Files:** Create `site/logic.js`, `tests/logic.test.js`, `package.json` (`{"type":"module","scripts":{"test":"node --test tests/"}}`)

**Interfaces — Produces:**
- `POSITIONS: string[]`, `FORMATION: {GK,DEF,MID,FWD}`
- `escapeHtml(value: any) -> string`
- `cleanPlayer(input: {name,pos,rating}, existing: Player[] = [], editingId: string|null = null) -> {ok:true, player:{name,pos,rating}} | {ok:false, error:string}`
- `cleanResult(input: {gf, ga, scorers?: {[id]:n}, assists?: {[id]:n}}) -> {ok:true, result:{gf,ga,scorers,assists}} | {ok:false, error:string}`
- `nextAvailability(current: string|undefined) -> "in"|"maybe"|"out"`

- [ ] **Step 1: Write failing tests**
  - `cleanPlayer` trims and collapses spaces (`"  Kai   T "` → `"Kai T"`); empty name → error `"Enter a name"`; duplicate name case-insensitively → error containing `"already in the squad"` unless `editingId` is that player; unknown pos → `"MID"`; rating `"9"` → 5, `"0"` → 1, `"x"` → 3; name capped at 40 chars.
  - `cleanResult({gf:"3", ga:"1", scorers:{a:"2", b:0}})` → `{gf:3, ga:1, scorers:{a:2}, assists:{}}`; `gf:""`, `gf:-1`, `gf:1.5` → error `"Enter the score as whole numbers"`; scorers summing above `gf` → error containing `"more goals"`; same for assists.
  - `escapeHtml escapes markup characters`: `'<b a="1">&\''` → `'&lt;b a=&quot;1&quot;&gt;&amp;&#39;'`; `null` → `""`.
  - `nextAvailability`: `undefined→"in"`, `"in"→"maybe"`, `"maybe"→"out"`, `"out"→"in"`.
- [ ] **Step 2:** `npm test` → FAIL (module not found).
- [ ] **Step 3:** Implement in `site/logic.js`.
- [ ] **Step 4:** `npm test` → all pass.
- [ ] **Step 5:** Commit `logic: validation helpers`.

### Task 2: Match day

**Files:** Modify `site/logic.js`, `tests/logic.test.js`

**Interfaces — Produces:**
- `availabilitySummary(players, availability = {}, needed = 7) -> {in:string[], maybe:string[], out:string[], unknown:string[], short:number}` (ids in squad order; `short = max(0, needed - in.length)`)
- `suggestLineup(players, availability = {}, formation = FORMATION) -> {slots: {pos, id: string|null, offPos: boolean}[], subs: string[]}` — slots ordered GK, DEF, DEF, MID, MID, MID, FWD.
- `nextFixture(fixtures, today: string) -> Fixture|null` — earliest without `result` with `date >= today`, then by time.

Lineup algorithm: candidates = players marked `"in"`, sorted rating desc then name asc. (1) Fill each slot with a natural-position candidate. (2) If GK is empty and candidates remain, the lowest-rated remaining candidate goes in goal, `offPos: true`. (3) Fill empty outfield slots in slot order with the best remaining candidates, `offPos: true`. (4) Remaining candidates are subs in sorted order.

- [ ] **Step 1: Write failing tests:** summary counts and `short`; `lineup fills natural positions best-first` (two MIDs rated 5 and 2 with three MID slots and a spare MID rated 4 → picks 5, 4, and the next); `maybe` and `out` players never selected; `lineup puts someone in goal when no GK is in`; `lineup leaves null slots when short` (4 in → 3 null slots, no throw); a missing FWD filled by best remaining with `offPos`; `nextFixture` skips past and played fixtures and returns null when none.
- [ ] **Step 2:** `npm test` → new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → pass.
- [ ] **Step 5:** Commit `logic: availability, lineup, next fixture`.

### Task 3: Teams and stats

**Files:** Modify `site/logic.js`, `tests/logic.test.js`

**Interfaces — Produces:**
- `splitTeams(players, ids: string[]) -> {a:string[], b:string[], ratingA:number, ratingB:number}` — GKs placed first, then others; each group rating desc, name asc; each player goes to the side with the lower total unless that side already has `ceil(n/2)`; ties go to the side with fewer players, then A.
- `teamRecord(fixtures) -> {played, won, drawn, lost, gf, ga, gd, points, form: ("W"|"D"|"L")[]}` — `form` is the last five by date, oldest first.
- `playerStats(players, fixtures) -> {id, name, apps, goals, assists}[]` — apps = played fixtures where availability was `"in"`; sorted goals desc, assists desc, name asc; every squad player listed.

- [ ] **Step 1: Write failing tests:** ratings `[5,4,3,3,2,1]` → totals 9 and 9, sizes 3 and 3; five players → sizes 3 and 2; two GKs end on opposite sides; record from W 6-3, L 1-2, D 2-2 → `{played:3, won:1, drawn:1, lost:1, gf:9, ga:7, gd:2, points:4}`, form `["W","L","D"]` in date order even when input is shuffled; unplayed fixtures ignored; `stats ignore players no longer in the squad`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → pass.
- [ ] **Step 5:** Commit `logic: even teams, record, player stats`.

### Task 4: Store

**Files:** Create `site/store.js`

**Interfaces — Produces:** `createStore(onChange: (state) => void) -> {state, savePlayer(id|null, data), deletePlayer(id), saveFixture(id|null, data), setAvailability(fixtureId, playerId, value), deleteFixture(id), saveTeamName(name)}`; `state = {mode: "loading"|"cloud"|"local", readOnly, team:{name}, players:[], fixtures:[], note}`.

- Waits up to 1.5 s for `window.claude`; `use("db")` null → local mode. A 10 s timer without a `fromCache:false` snapshot → local mode with a note; a db that answers later switches back to cloud.
- Cloud: one `onSnapshot` each on `players`, `fixtures`, `settings/team`; writes chained per document path; `invalid_argument` on write → `readOnly = true`.
- Local: key `sevens-team-v1` in localStorage inside try/catch.
- Verified in Task 6 with a fake db (no unit test: it is glue around the platform API).
- [ ] Commit `store: db with local fallback`.

### Task 5: Page

**Files:** Create `site/index.html`, `site/app.js`

Views by hash: `#match` (default: pitch SVG from `suggestLineup`, fixture details, availability taps, result form once the date has passed), `#squad` (add form, table with apps/goals/assists, edit, two-tap remove), `#results` (record figures, form chips, scorer bars, result list), `#teams` (tick players, split, tap to move). Lists re-render into their own containers; forms are static so typing is never interrupted. Sample-data line shown while any record has `sample: true`.
- [ ] Commit `page: views and styles`.

### Task 6: Browser check

**Files:** Create `tests/browser-check.mjs`

Playwright + `/usr/bin/google-chrome` over a local static server: (a) local mode — add players, set availability, see lineup, enter a result, split teams, reload and see data kept; (b) cloud mode with an in-memory fake `claude.use("db")` — the same writes land at `players/<id>` and `fixtures/<id>`; zero console errors; screenshots at 390 and 1280 wide, light and dark.
- [ ] Run → all checks pass; look at the screenshots. Commit `test: browser check`.

### Task 7: Publish

- [ ] `publish_files` (index.html, app.js, store.js, logic.js) with `capabilities: {db:{}}`; `db_write` the sample squad, one upcoming and three played fixtures; `db_list` each collection to confirm.
