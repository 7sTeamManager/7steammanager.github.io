# Team pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** many teams (7 or 11-a-side), shareable view-only links, several managers, manager-only ratings.
**Architecture:** logic.js gains formats and manager-list helpers; store.js gains configurable paths, private docs and a signed-in user; new `site/teams.js` creates and lists teams; app.js gains a home view and team-aware header. Firebase only on `agzzgaara.github.io` (or `?backend=firebase`).
**Spec:** `docs/superpowers/specs/2026-12-18-team-pages-design.md`

## Global constraints
- Formats exactly 7 → `{GK:1, DEF:2, MID:3, FWD:1}`, 11 → `{GK:1, DEF:4, MID:4, FWD:2}`; needed players = format.
- Emails stored lower-case; max 10 managers; the creator (`ownerEmail`) cannot be removed.
- Paths as in the spec. The `db` interface gains `merge(data)` (create-or-merge) for `users/{uid}`.

## Review focus
1. Opening a link to a team that does not exist → "Team not found", link home (Task 4 browser check).
2. A signed-in non-manager → view-only, no ratings, no manager list (Task 4).
3. Removing the creator or adding an 11th manager → refused with a message (Task 1 tests).
4. A lineup saved by a manager names a player later removed → visitor view shows an open spot, no crash (Task 1 test on `normaliseFixture`).
5. Switching a team from 7 to 11-a-side → pitch and headcount follow at once (Task 4).

### Task 1: logic — formats, teams, managers, saved lineups (TDD)
`FORMATIONS`, `formationFor(format)`, `cleanTeam({name, format})`, `normaliseTeam(raw)`, `cleanEmail(v)`, `addManager(access, email)`, `removeManager(access, email)`, `normaliseAccess(raw)`; `normaliseFixture` keeps a valid `lineup: {slots, subs}`; 11-a-side `suggestLineup` test.

### Task 2: store — paths, private docs, user (TDD)
Options `paths: {players, fixtures, team}`, `privatePaths: {access, ratings}`. `setUser(user)` subscribes private docs and sets `readOnly` from the manager list. Ratings merge into players; `savePlayer` writes ratings to the private doc when it exists. `saveTeam(fields)` keeps `ownerUid`. `setAvailability(fid, pid, value, extra)`. `saveAccess(access)`.

### Task 3: teams.js (TDD)
`createTeam(db, user, team) → id`, `watchMyTeams(db, uid, cb)`, `rememberTeam(db, uid, team)`.

### Task 4: page + browser check
Home view (sign in, my teams, create form). Team header: format, share link, sign in/out, my teams. Managers panel on Squad (managers only). 11-a-side pitch. Pretend Firebase in the browser check enforces the spec's rules; checks owner, co-manager, visitor, non-manager, 11-a-side, missing team, no console errors; earlier checks still pass.

### Task 5: ship
`firestore.rules` for the spec; merge, push, confirm deploy; hand over rules.
Ruling (team pages): Agnelo added 5-a-side, all formations and bench sizes mid-build; FORMATIONS became FORMATS with named formations, team gains formation+bench; earlier tests updated to the new spec.
