# Autopilot: the app runs the team's week

Date: 22 December 2026. Agnelo asked to "fully automate this as well" and leaves the calls to me, so this design was not held for a sign-off. Calls I made are marked **(call)**.

## Why

Running a 7s side is mostly admin: typing in fixtures, chasing who's in, picking a team, typing in scores. The app should do all of it, and only ask a person for things nobody else knows (who scored).

## What it does

1. **League matches come in by themselves.** The Trent Park leagues publish fixtures, scores and tables on football5s.spawtz.com. A robot (GitHub Actions) reads those public pages and publishes them with the site as `league.json`. A manager picks their league team once; every match, score and the table then fill in, including next season's, because the link is the league's own team number.
2. **Teams outside the league** set "we play every Sunday at 10:00" and get the next four weeks' matches made for them.
3. **Players reply themselves.** A players' link carries a secret key. With it, a player picks their name once on their phone, then taps In, Maybe or Out. They can tick "in every week unless I say otherwise", and add themselves to the squad. The link can change nothing else. The view-only link still exists.
4. **The lineup follows the replies.** Managers' phones save the best lineup (it uses private ability ratings). Everyone else sees that lineup, repaired on the spot if someone has dropped out since.
5. **"What needs you"** at the top for managers: either "nothing", or the one or two things only a person can do (who scored, two short for Sunday).
6. **Group message ready to send:** the right text for the moment (who hasn't replied, or the starting lineup), opened in WhatsApp. WhatsApp has no way for a site to post into a group by itself **(limit)**.
7. **Calendar:** each league team has a calendar players can subscribe to, kept up to date by the robot.
8. **The site checks itself** every day: page up, Google accepts the sign-in address, private data still private, league data still readable. A problem opens a GitHub issue naming Agnelo; it closes itself when fixed.

## Not doing

- Push notifications: they need a server key only Agnelo can add. Calendar and the group message cover it for now.
- Working out scorers: nobody publishes them.
- Buying a domain.

## How it fits together

- `robot/` (Node, no packages): `spawtz.mjs` reads the league's pages, `league.mjs` fetches and writes `site/league.json` and `site/cal/<team>.ics`, `check.mjs` is the daily check.
- `site/auto.js`: pure functions. Turns league data or the weekly slot into matches, merges them with what the team saved, applies "in every week", repairs a lineup, writes the group message, lists what needs a manager.
- `site/store.js`: keeps the saved records and the automatic matches separate, and shows them merged.
- `site/player.js`: the player's own card.

### Matches: who wins

The league decides date, time, opponent, pitch and score. The team's saved record adds replies, lineup, scorers and assists. A match typed in by hand on the same day as a league match is treated as the same match.

Match ids are `lg-<date>-<league match id>` and `wk-<date>`. The date is part of the id on purpose: if the league moves a match to another day, old replies no longer count **(call)**.

### Players' link rules

A player's save is a batch: a "knock" holding the key (`teams/{id}/private/knock`, unreadable) plus the change. The rules accept the change only if a knock with the right key was written in the same save, so the key never appears in anything the public can read. The change may only be: one reply on one match, a new player's name and position, or the every-week tick.

## Being a good guest on the league's site

Only pages its robots.txt allows (not team profiles or its calendar feed). Twice a day, plus match evenings only while a score is missing. One request at a time with a pause, and a clear name in the user agent. If the pages change shape, the last good data stays up and the daily check says so.
