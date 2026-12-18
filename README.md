# 7s Team Manager

[![Test and deploy](https://github.com/7sTeamManager/7steammanager.github.io/actions/workflows/pages.yml/badge.svg)](https://github.com/7sTeamManager/7steammanager.github.io/actions/workflows/pages.yml)

**Live: https://7steammanager.github.io/** (sign in with Google to create a team)

Free team pages for grassroots football: 5, 7 and 11-a-side. A manager creates their team's page, keeps the squad, availability, lineup, results and stats there, and shares one link with the players.

![Match view on desktop](docs/screenshots/match-desktop-dark.png)

| Match (phone) | Results (phone) |
|---|---|
| ![Match view on a phone](docs/screenshots/match-phone.png) | ![Results view on a phone](docs/screenshots/results-phone.png) |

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
| `site/store.js` | Storage: one interface over Firebase, the claude.ai artifact database or localStorage; team paths, private manager list and ratings, one write at a time per document, repair of malformed records. |
| `site/app.js` | Rendering and events for the four views (`#match`, `#squad`, `#results`, `#teams`), team settings, managers and share link. |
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

Every push to `main` runs the unit tests in GitHub Actions. If they pass, the `site/` folder is published to GitHub Pages ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)). A failing test blocks the deploy.

## Tests

```bash
npm test                                  # 82 unit tests (Node 22+, no install needed)
npm install && npx playwright install chromium
npm run test:browser                      # 70 checks in headless Chromium
```

The browser check clicks through the whole app in local mode, against an in-memory stand-in for the claude.ai database (`tests/fake-db.js`), and on team pages against a pretend Firebase shared by several browsers that enforces the same rules as `firestore.rules` (owner, co-manager, visitor, signed-in stranger, missing team). It checks for console errors and horizontal scrolling, and saves screenshots at phone and desktop sizes in light and dark to `test-results/screenshots/`.

## How it was made

Built with Claude (Anthropic) using the [Superpowers](https://github.com/obra/superpowers) workflow:

1. A short design: [`docs/superpowers/specs/`](docs/superpowers/specs/)
2. An implementation plan split into small tasks: [`docs/superpowers/plans/`](docs/superpowers/plans/)
3. Test-driven development. Every function started as a failing test (`git log` shows the order).
4. A browser check, then a final review. The review caught one bug: a malformed saved record could blank the page. It was fixed with a test that reproduced it first.
