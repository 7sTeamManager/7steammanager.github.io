# Team pages — design

Date: 2026-12-18. Approved by Agnelo in chat ("yes", plus 11-a-side and co-managers).

## Intent
Turn the single-team manager into a site any grassroots side can use: a manager creates their team's page, keeps the squad, availability, lineup, results and stats there, and shares a link with the players. Agnelo's own Rootz League 7s side becomes one team among many.

## Goals
- Sign in with Google to create a team: name plus format, **7-a-side (2-3-1)** or **11-a-side (4-4-2)**.
- **My teams** on the home page; one person can run several teams.
- Each team has its own link (`?team=<id>`). Anyone with it sees the team view-only, no account needed. There is no public list of teams.
- **Managers:** the creator plus anyone an existing manager adds by Google email. Managers edit everything; others view. A manager can remove other managers, never the creator. Up to 10 managers.
- **Ability ratings are manager-only**, stored apart from the public player list. Visitors see the lineup the managers' ratings produced, saved with the fixture whenever a manager changes availability.
- Everything from the single-team version keeps working: claude.ai artifact (one shared squad) and this-browser mode.

## Non-goals
Players marking their own availability, a public directory or search, league tables across teams, deleting a team from the page (possible later), custom formations.

## Anti-goals
- A manager's email, or any rating, readable by someone who is not a manager.
- Anyone other than a team's managers able to change it, whatever the page code does: the database rules enforce this, not the page.
- A link that shows a blank page: a missing team says so.

## Data (Firestore)
- `teams/{id}`: `{name, format: 7|11, ownerUid, created}`, readable by anyone with the id.
- `teams/{id}/players/*`, `teams/{id}/fixtures/*`: readable by anyone, written by managers.
- `teams/{id}/private/access`: `{ownerEmail, managers: [emails]}`, managers only.
- `teams/{id}/private/ratings`: `{ratings: {playerId: 1-5}}`, managers only.
- `users/{uid}`: `{teams: {teamId: {name, format}}}`, the signed-in user only. A co-manager's list gains a team the first time they open its link signed in.

## Approaches considered
1. **Firebase with per-team managers enforced by rules — chosen.** No server to run; rules do the security; fits the existing adapter.
2. Invite links for co-managers: friendlier, but needs a server or a token scheme the rules can check; email is enough for a grassroots side.
3. A backend (Node + Postgres): most flexible, but hosting, costs and upkeep before anyone uses it.

## Left to the builder
Layout and wording, ids, the 11-a-side pitch positions, sample data (none on Pages).
