# 7s Team Manager

[![Test and deploy](https://github.com/7sTeamManager/7steammanager.github.io/actions/workflows/pages.yml/badge.svg)](https://github.com/7sTeamManager/7steammanager.github.io/actions/workflows/pages.yml)

**Live: https://7steammanager.github.io/** (sign in with Google to create a team)

Free team pages for grassroots football, 5, 7 and 11-a-side, that run themselves. Teams in the Trent Park Sunday 7s get their fixtures, scores and league table filled in automatically. Players tap in or out from one link, the lineup picks itself, and the site checks itself every day.

![Match view on desktop](docs/screenshots/match-desktop-dark.png)

| Match (phone) | Results (phone) |
|---|---|
| ![Match view on a phone](docs/screenshots/match-phone.png) | ![Results view on a phone](docs/screenshots/results-phone.png) |

## What runs by itself

- **League matches:** pick your league team once. A robot reads the league's public pages twice a day, and every half hour on match nights while a score is missing, so fixtures, kick-off changes, scores and the table appear without typing. New seasons follow on by themselves.
- **Weekly matches** for teams outside the league: "we play every Sunday at 10:00" makes the next four weeks' matches.
- **Players' link:** players pick their name once, then tap In, Maybe or Out. They can tick "in every week unless I say otherwise" and add themselves to the squad. A secret key in the link allows that and nothing else; managers can replace it.
- **Lineup:** follows the replies. Managers' phones save the best one; everyone else sees it put right if someone drops out.
- **What needs you:** managers see the one or two things only a person can do, or "Nothing needs you".
- **Group message:** the right text for the moment (who hasn't replied, the starting side, the result), opened in WhatsApp.
- **Calendar:** each league team has a calendar players can follow.
- **The site itself:** checked after every publish and every morning (page up, Google accepts the sign-in, private data private, league data coming in). A problem opens a GitHub issue; it closes when fixed.

## Features

- **Team pages:** sign in with Google, create a team (5, 7 or 11-a-side), and share its link. Anyone with the link sees it view-only, with no account needed. There is no public list of teams.
- **Installable:** add it to your home screen on iPhone (Safari → Share → Add to Home Screen) or Android (Chrome → Install app). It opens full-screen, starts offline, and opens straight to the last team you viewed.
- **Badge:** managers upload a picture in Team settings; it is cropped to a square and shrunk to a few KB, stored with the team. No picture shows the team's initials.
- **Managers:** the creator plus anyone an existing manager adds by Google email (up to 10). Only managers can edit, and only managers see the manager list and ability ratings. The creator can't be removed.
- **Formations and bench:** 5-a-side (1-2-1, 2-2, 2-1-1, 1-1-2, 3-1; bench 3), 7-a-side (2-3-1, 3-2-1, 3-1-2, 2-1-2-1, 2-2-2, 1-3-2; bench 5), 11-a-side (4-4-2, 4-3-3, 4-2-3-1, 4-5-1, 4-1-4-1, 4-4-1-1, 4-3-2-1, 4-1-2-1-2, 3-5-2, 3-4-3, 3-4-1-2, 5-3-2, 5-4-1; bench 7). Managers can change both.

- **Squad:** add, edit and remove players with a position (GK, DEF, MID, FWD) and a 1–5 ability rating.
- **Availability:** tap a player to cycle through in, maybe and out. A headcount shows how many more you need to make seven.
- **Suggested lineup:** the team's formation drawn on a pitch, picked from players who are in, best first, then the bench and anyone else available. Anyone covering another position is flagged. If no keeper is in, someone still goes in goal.
- **Results:** enter the score plus scorers and assists. Shows the season record (P, W-D-L, goal difference, points), form over the last five, and top scorers.
- **Training teams:** tick who turned up and split them into two even sides by rating, keepers on opposite teams. Tap a player to move them across.
- **Saving:** on the GitHub Pages site, Firebase (Firestore and Google sign-in), protected by [`firestore.rules`](firestore.rules). On claude.ai, the artifact's shared database. Anywhere else, the browser's localStorage.

## How it's built

Plain HTML, CSS and JavaScript modules. No framework, no build step.

| File | Job |
|---|---|
| `site/logic.js` | Pure functions: validation, lineup, availability, team split, record, player stats. No DOM, no storage. |
| `site/auto.js` | Pure functions for the autopilot: league data or a weekly slot into matches, joining them with what the team saved, lineup repair, what needs a manager, group messages. |
| `site/store.js` | Storage: one interface over Firebase, the claude.ai artifact database or localStorage; team paths, private manager list and ratings, the players' link, one write at a time per document, repair of malformed records. |
| `site/app.js` | Rendering and events for the four views (`#match`, `#squad`, `#results`, `#teams`), team settings, managers and share link. |
| `site/panels.js`, `site/player.js` | The autopilot's cards: league picker, what needs you, sharing, messages, table; and the player's own card. |
| `robot/league.mjs`, `robot/spawtz.mjs` | Reads the league's public pages and writes `league.json` and a calendar per team. Keeps the last good data if a page can't be read. |
| `robot/check.mjs` | The daily check, and the switch that picks the sign-in address Google accepts. |
| `site/home.js`, `site/teams.js` | The home page: sign in, My teams, create a team. |
| `site/firebase-db.js` | Adapts the Firestore SDK to the store's small database interface (tested in Node with the SDK passed in). |
| `site/firebase-connect.js`, `site/firebase-config.js` | Loads Firebase from gstatic and wires Google sign-in. The config is public by design; the rules decide access. |
| `firestore.rules` | Who can read and write what. Paste into Firebase → Firestore → Rules. |
| `site/index.html` | Markup and styles, light and dark themes. |

## Run it

```bash
npm start            # serves site/ at http://localhost:3000
```

ES modules don't load from `file://`, so open the page through a local server, not by double-clicking `index.html`.

## Deployment

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) does it all:

- **Every push to `main`** runs the unit tests, the browser check and the database rules tests, then publishes `site/` with fresh league data. A failing test blocks the publish.
- **On a timer** the robot reads the league again, and publishes only if something changed.
- **After each publish and every morning** the live site is checked.

`firestore.rules` is the one thing published by hand: paste it into Firebase → Firestore → Rules when it changes.

## Tests

```bash
npm test                                  # 163 unit tests (Node 22+, no install needed)
npm install && npx playwright install chromium
npm run test:browser                      # 117 checks in headless Chromium
npm install --no-save firebase-tools firebase @firebase/rules-unit-testing
npm run test:rules                        # 10 tests of firestore.rules in Firebase's emulator (needs Java 25)
```

The robot's tests use trimmed copies of the league's real pages (`tests/league/`). The browser check clicks through the whole app in local mode, against an in-memory stand-in for the claude.ai database (`tests/fake-db.js`), and on team pages against a pretend Firebase shared by several browsers (owner, co-manager, player with the link, visitor, signed-in stranger, missing team). It checks for console errors and horizontal scrolling, and saves screenshots at phone and desktop sizes in light and dark to `test-results/screenshots/`. The rules themselves are tested against Firebase's own emulator, including attempts to ride on someone else's save.

## How it was made

Built with Claude (Anthropic) using the [Superpowers](https://github.com/obra/superpowers) workflow:

1. A short design: [`docs/superpowers/specs/`](docs/superpowers/specs/)
2. An implementation plan split into small tasks: [`docs/superpowers/plans/`](docs/superpowers/plans/)
3. Test-driven development. Every function started as a failing test (`git log` shows the order).
4. A browser check, then a final review. The review caught one bug: a malformed saved record could blank the page. It was fixed with a test that reproduced it first.
