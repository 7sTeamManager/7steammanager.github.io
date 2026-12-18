# 7s Team Manager

[![Test and deploy](https://github.com/Agzzgaara/7s-team-manager/actions/workflows/pages.yml/badge.svg)](https://github.com/Agzzgaara/7s-team-manager/actions/workflows/pages.yml)

**Live demo: https://agzzgaara.github.io/7s-team-manager/** (the demo saves to your own browser only)

A one-page web app for running a 7-a-side football team: who's in for Sunday, a suggested starting seven drawn on a pitch, results and top scorers, and even teams for training.

![Match view on desktop](docs/screenshots/match-desktop-dark.png)

| Match (phone) | Results (phone) |
|---|---|
| ![Match view on a phone](docs/screenshots/match-phone.png) | ![Results view on a phone](docs/screenshots/results-phone.png) |

## Features

- **Squad:** add, edit and remove players with a position (GK, DEF, MID, FWD) and a 1–5 ability rating.
- **Availability:** tap a player to cycle through in, maybe and out. A headcount shows how many more you need to make seven.
- **Suggested lineup:** a 2-3-1 shape on a pitch, picked from players who are in, best first. Anyone covering another position is flagged. If no keeper is in, someone still goes in goal.
- **Results:** enter the score plus scorers and assists. Shows the season record (P, W-D-L, goal difference, points), form over the last five, and top scorers.
- **Training teams:** tick who turned up and split them into two even sides by rating, keepers on opposite teams. Tap a player to move them across.
- **Saving:** on claude.ai it uses the artifact's shared database, so everyone the page is shared with sees the same squad. Anywhere else it saves to the browser's localStorage.

## How it's built

Plain HTML, CSS and JavaScript modules. No framework, no build step.

| File | Job |
|---|---|
| `site/logic.js` | Pure functions: validation, lineup, availability, team split, record, player stats. No DOM, no storage. |
| `site/store.js` | Storage: the artifact database (`claude.use("db")`) with a localStorage fallback, one write at a time per document, and repair of malformed records. |
| `site/app.js` | Rendering and events for the four views (`#match`, `#squad`, `#results`, `#teams`). |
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
npm test                                  # 40 unit tests (Node 22+, no install needed)
npm install && npx playwright install chromium
npm run test:browser                      # 37 checks in headless Chromium
```

The browser check clicks through the whole app in local mode and again against an in-memory stand-in for the database (`tests/fake-db.js`). It checks for console errors and horizontal scrolling, and saves screenshots at phone and desktop sizes in light and dark to `test-results/screenshots/`.

## How it was made

Built with Claude (Anthropic) using the [Superpowers](https://github.com/obra/superpowers) workflow:

1. A short design: [`docs/superpowers/specs/`](docs/superpowers/specs/)
2. An implementation plan split into small tasks: [`docs/superpowers/plans/`](docs/superpowers/plans/)
3. Test-driven development. Every function started as a failing test (`git log` shows the order).
4. A browser check, then a final review. The review caught one bug: a malformed saved record could blank the page. It was fixed with a test that reproduced it first.
