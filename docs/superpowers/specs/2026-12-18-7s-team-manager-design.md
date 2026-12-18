# 7s Team Manager — short design

Date: 2026-12-18. Agnelo asked Claude to pick the project and build it ("just make one yourself"), so every call below is Claude's, stated so he can change it.

## Intent
A manager for a 7-a-side Sunday league side (Rootz League, Trent Park) that he plays in and coaches. It replaces the group-chat headcount and the "who scored?" arguments: one page that knows the squad, who is in for the next match, a sensible starting seven, the season record and the top scorers. It doubles as a portfolio piece for software apprenticeship applications, so it is built test-first with a clean history.

## Goals
- Squad: add, edit, remove players with name, preferred position (GK, DEF, MID, FWD) and a 1–5 ability rating.
- Next match: opponent, date, time, venue; tap each player to cycle In → Maybe → Out; headcount and how many more are needed to make 7.
- Suggested lineup on a drawn pitch in a 2-3-1 shape (1 GK, 2 DEF, 3 MID, 1 FWD) from players marked In, best-rated first; anyone filling a spot that isn't their position is flagged; the rest are subs.
- Results: enter the score and who scored and assisted; season record (P W D L, goals for and against, goal difference, points at 3/1/0), form of the last five, top scorers and assists.
- Training: split a chosen set of players into two even teams by rating, keepers on opposite sides; tap a player to move them across.
- Saved between visits, and visible to anyone he shares the page with.

## Non-goals
Payments and subs fees, league tables for other teams, messaging players, player logins, photos.

## Anti-goals
- Losing data: a slow connection must never wipe or overwrite what is saved.
- A lineup that silently plays someone out of position, or leaves no keeper when an outfield player could go in goal.

## Constraints
- One artifact on claude.ai: plain HTML, CSS and ES modules; no build step; no outside requests.
- Data in the artifact's database (db capability); when that is unavailable (signed out, preview), the browser's own storage, with a visible note.
- Works on a phone first: most use is pitch-side.

## Approaches (Claude's call)
1. **Hand-built page with the artifact database — chosen.** Real app code he can show; testable logic; data shared live with anyone he invites.
2. A spreadsheet (Sheets type): quick to make, but no pitch lineup, no team splitter, and nothing to show as code.
3. A full app on a hosting platform (React plus a backend): more realistic stack, but accounts, deploys and costs before he sees anything.

## Calls left to the builder
Exact layout and wording, sample data for the first visit (marked as sample), tie-breaks inside the lineup and team splitter as long as they are deterministic.
