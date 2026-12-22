# Autopilot Implementation Plan

**Goal:** The app fills in matches, scores, replies and lineups by itself, and checks itself every day.

**Spec:** docs/superpowers/specs/2026-12-22-autopilot-design.md

## Global constraints

- No build step and no runtime packages. Robot code is plain Node 22.
- Everything keeps working before the new database rules are published: league matches, weekly matches, lineup, messages. Only the players' link waits for them.
- Ratings, manager emails and the players' key never reach a public document.
- British English, plain words on screen.

## Review focus

1. League page with no matches, or a changed layout: keep the last good data, never wipe a team's fixtures.
2. A match in progress with a half-time score: not a result yet.
3. A match typed in by hand on the same day as a league match: one match on screen, scorers kept.
4. Two managers' phones open at once: no endless lineup saves; no lineup saved before ratings have loaded.
5. A players' link that has been replaced: a clear message, nothing saved.

## Tasks

- [x] 1. `robot/spawtz.mjs`: `parseLeagueList(html)`, `parseMatches(html)`, `parseTable(html)`, tested on trimmed copies of the real pages in `tests/league/`.
- [x] 2. `robot/league.mjs`: `mergeDivision(old, fresh, now)`, `sameData(a, b)`, `calendar(division, teamId)`; command that writes `league.json` and calendars.
- [x] 3. `site/auto.js`: `leagueTeams`, `suggestTeam`, `currentDivision`, `leagueMatches`, `weeklyMatches`, `mergeFixtures`, `withRegulars`, `repairLineup`, `whatNeedsYou`, `groupMessage`.
- [x] 4. `site/store.js`: `setLeague(data)`, merged `state.fixtures`, `saveLineup`, `skipMatch`; team fields `league` and `weekly`; player field `regular`.
- [x] 5. Players' link: `db.batch`, store `reply`, `joinSquad`, `setRegular`, `makePlayersLink`; `firestore.rules`; rules tests against Firebase's emulator in CI.
- [x] 6. Screens: league picker, weekly slot, player card, "what needs you", group message, league table, calendar button.
- [x] 7. `robot/check.mjs` and the workflow: schedule, league job, tests, deploy only when something changed, daily check with an issue.
- [ ] 8. Browser check on phone and desktop, final self-review, publish, check the live site.

## Rulings

- Google was refusing the site's own sign-in address (found by the new check on 22 December). Rather than another hand switch, the robot now asks Google at every publish and picks the address that works.
- A full-page sign-in is only tried through the site's own address. Anywhere else Safari ends on Firebase's "missing initial state" page.
- The league's team number is the link, not its name or season, so a rename or a new season needs nothing from the manager.
