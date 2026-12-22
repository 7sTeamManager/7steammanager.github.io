import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLeagueList, parseMatches, parseTable, londonToUtc } from '../robot/spawtz.mjs';
import { mergeDivision, buildData, sameData, calendar } from '../robot/league.mjs';

// Trimmed copies of the league's real pages (22 December 2026).
const page = (name) => readFileSync(new URL(`./league/${name}.html`, import.meta.url), 'utf8');

test('the league list gives every Trent Park division, and nothing from other venues', () => {
  const list = parseLeagueList(page('list'));
  assert.deepEqual(list.map((d) => [d.id, d.league, d.season, d.division, d.format]), [
    ['64-29-102', 'Trent Park NXT LVL 5s', 'Season 2', "NXT LVL 5's League", 5],
    ['60-13-94', 'Trent Park NXT LVL 7s', 'Season 6', 'Div 1', 7],
    ['60-13-95', 'Trent Park NXT LVL 7s', 'Season 6', 'Div 2', 7],
    ['66-13-105', 'Trent Park Sunday 7s with Rootz TV', 'Season 7', 'Division One', 7],
    ['66-13-106', 'Trent Park Sunday 7s with Rootz TV', 'Season 7', 'Division Two', 7],
  ]);
  const one = list[3];
  assert.equal(one.fixturesUrl, 'https://football5s.spawtz.com/Leagues/Fixtures.aspx?SportId=0&VenueId=0&LeagueId=66&SeasonId=13&DivisionId=105');
  assert.equal(one.standingsUrl, 'https://football5s.spawtz.com/Leagues/Standings?SportId=0&VenueId=0&LeagueId=66&SeasonId=13&DivisionId=105');
});

test('upcoming matches: date, time, pitch, teams and the league’s match number', () => {
  const m = parseMatches(page('fixtures'));
  assert.equal(m.length, 8);
  assert.deepEqual(m[0], { id: '9145', date: '2027-01-03', time: '18:00', pitch: 'Pitch 9', h: '512', a: '751', home: 'GREAT AGE FC', away: 'BOVAHOLICS' });
  assert.deepEqual([m[1].home, m[1].h], ['3:14', '789']);
  assert.equal(m[7].date, '2027-01-10');
  assert.ok(m.every((x) => x.hg === undefined && x.off === undefined));
});

test('played matches carry the score', () => {
  const m = parseMatches(page('standings'));
  assert.equal(m.length, 8);
  assert.deepEqual(m[0], { id: '9129', date: '2026-11-29', time: '18:00', pitch: 'Pitch 9', h: '789', a: '610', home: '3:14', away: 'UNREAL MADRID', hg: 8, ag: 0 });
  assert.deepEqual([m[1].hg, m[1].ag], [8, 11]);
});

test('a postponed match is marked off, and rows without two teams are skipped', () => {
  const row = (score, away = '<a href="?TeamId=2">B</a>') => `<table class="FTable"><tr class="FHeader"><td colspan="5">Sunday 7 Feb 2027</td></tr><tr class="FRow"><td class="FDate">18:00</td><td class="FPlayingArea">Pitch 9</td><td class="FHomeTeam"><a href="?TeamId=1">A &amp; Co</a></td><td class="FScore"><nobr data-fixture-id="5">${score}</nobr></td><td class="FAwayTeam">${away}</td></tr></table>`;
  assert.deepEqual(parseMatches(row('Postponed')), [{ id: '5', date: '2027-02-07', time: '18:00', pitch: 'Pitch 9', h: '1', a: '2', home: 'A & Co', away: 'B', off: true }]);
  assert.deepEqual(parseMatches(row('vs', 'BYE')), []);
  assert.deepEqual(parseMatches('<p>Sorry, something went wrong</p>'), []);
});

test('the table keeps the league’s order and reads columns by their headings', () => {
  const t = parseTable(page('standings'));
  assert.equal(t.length, 8);
  assert.deepEqual(t[0], { t: '512', name: 'GREAT AGE FC', p: 4, w: 3, d: 1, l: 0, f: 26, a: 18, gd: 8, pts: 10 });
  assert.deepEqual([t[1].name, t[1].p, t[1].w, t[1].d, t[1].l, t[1].gd, t[1].pts], ['3:14', 4, 3, 0, 1, 16, 9]);
  assert.equal(t[7].name, 'VOID FC');
  assert.deepEqual(parseTable('<p>nothing here</p>'), []);
});

test('London kick-off times become the right moment in winter and summer', () => {
  assert.equal(londonToUtc('2027-01-03', '18:00').toISOString(), '2027-01-03T18:00:00.000Z');
  assert.equal(londonToUtc('2027-07-04', '18:00').toISOString(), '2027-07-04T17:00:00.000Z');
});

// ---------- merging a fresh read with what we already had ----------

const info = { id: '66-13-105', league: 'L', season: 'Season 7', division: 'One', format: 7, standingsUrl: 'https://x/s' };
const match = (id, date, extra = {}) => ({ id, date, time: '18:00', pitch: 'Pitch 9', h: '1', a: '2', home: 'A', away: 'B', ...extra });
const at = (iso) => new Date(iso);

test('a score only counts once the match has had time to finish', () => {
  const fresh = { matches: [match('1', '2027-01-03', { hg: 2, ag: 1 })], table: [] };
  const during = mergeDivision(null, info, fresh, at('2027-01-03T18:30:00Z'));
  assert.equal(during.matches[0].hg, undefined);
  const after = mergeDivision(during, info, fresh, at('2027-01-03T19:10:00Z'));
  assert.deepEqual([after.matches[0].hg, after.matches[0].ag], [2, 1]);
});

test('team names are kept once, not on every match', () => {
  const d = mergeDivision(null, info, { matches: [match('1', '2027-01-03')], table: [] }, at('2027-01-01T00:00:00Z'));
  assert.deepEqual(d.teams, { 1: 'A', 2: 'B' });
  assert.equal(d.matches[0].home, undefined);
  assert.equal(d.url, 'https://x/s');
});

test('a played match the league has stopped listing is kept; a cancelled future one goes', () => {
  const old = mergeDivision(null, info, { matches: [match('1', '2026-12-20'), match('2', '2027-01-10'), match('3', '2027-01-17')], table: [] }, at('2026-12-19T00:00:00Z'));
  const next = mergeDivision(old, info, { matches: [match('3', '2027-01-17')], table: [] }, at('2026-12-22T00:00:00Z'));
  assert.deepEqual(next.matches.map((m) => m.id), ['1', '3']);
});

test('a match moved to another day keeps its number and takes the new day', () => {
  const old = mergeDivision(null, info, { matches: [match('2', '2027-01-10')], table: [] }, at('2026-12-19T00:00:00Z'));
  const next = mergeDivision(old, info, { matches: [match('2', '2027-01-24')], table: [] }, at('2026-12-22T00:00:00Z'));
  assert.deepEqual(next.matches.map((m) => [m.id, m.date]), [['2', '2027-01-24']]);
});

test('an empty or broken read keeps the last good data and reports it', () => {
  const now = at('2026-12-22T12:00:00Z');
  const good = buildData(null, [{ info, page: { matches: [match('1', '2027-01-03')], table: [] } }], now);
  assert.equal(good.problems.length, 0);
  const bad = buildData(good.data, [{ info, page: { matches: [], table: [] } }], now);
  assert.deepEqual(bad.data.divisions, good.data.divisions);
  assert.match(bad.problems[0], /no matches/i);
  const down = buildData(good.data, [{ info, error: 'HTTP 503' }], now);
  assert.deepEqual(down.data.divisions, good.data.divisions);
  assert.match(down.problems[0], /503/);
  const noList = buildData(good.data, [], now);
  assert.deepEqual(noList.data.divisions.map((d) => d.id), ['66-13-105']);
});

test('a division that was not asked about this time is left exactly as it was', () => {
  const now = at('2027-01-03T19:30:00Z');
  const two = { ...info, id: '66-13-106', division: 'Two' };
  const old = buildData(null, [{ info, page: { matches: [match('1', '2027-01-03')], table: [] } }, { info: two, page: { matches: [match('2', '2027-01-03')], table: [] } }], at('2027-01-01T00:00:00Z')).data;
  const next = buildData(old, [{ info, page: { matches: [match('1', '2027-01-03', { hg: 1, ag: 1 })], table: [] } }, { info: two, keep: true }], now).data;
  assert.deepEqual(next.divisions.map((d) => [d.id, d.live, d.matches[0].hg]), [['66-13-105', true, 1], ['66-13-106', true, undefined]]);
});

test('last season stays after the league takes it off the list', () => {
  const now = at('2027-03-20T12:00:00Z');
  const s7 = buildData(null, [{ info, page: { matches: [match('1', '2027-01-03', { hg: 1, ag: 0 })], table: [] } }], now).data;
  const s8info = { ...info, id: '70-13-110', season: 'Season 8' };
  const both = buildData(s7, [{ info: s8info, page: { matches: [match('9', '2027-04-04')], table: [] } }], now).data;
  assert.deepEqual(both.divisions.map((d) => [d.season, d.live]), [['Season 8', true], ['Season 7', false]]);
});

test('only a real change counts as a change', () => {
  const pages = [{ info, page: { matches: [match('1', '2027-01-03')], table: [] } }];
  const a = buildData(null, pages, at('2026-12-22T07:00:00Z')).data;
  const b = buildData(a, pages, at('2026-12-22T17:00:00Z')).data;
  assert.ok(sameData(a, b));
  assert.equal(b.updated, a.updated, 'the "updated" time only moves when something changed');
  const c = buildData(b, [{ info, page: { matches: [match('1', '2027-01-03', { time: '19:00' })], table: [] } }], at('2026-12-23T07:00:00Z')).data;
  assert.equal(sameData(b, c), false);
  assert.equal(c.updated, '2026-12-23T07:00:00.000Z');
});

test('the team calendar has each upcoming match with a reminder', () => {
  const data = buildData(null, [{ info, page: { matches: [
    match('1', '2026-12-20', { hg: 3, ag: 1 }), match('2', '2027-01-03', { pitch: 'Pitch 9, back' }), match('3', '2027-01-10', { h: '7', home: 'C', a: '8', away: 'D' }), match('4', '2027-01-17', { off: true }),
  ], table: [] } }], at('2026-12-22T12:00:00Z')).data;
  const ics = calendar(data, '1', 'https://site/');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2, 'the played and the upcoming match, not other teams’ or postponed ones');
  assert.match(ics, /UID:lg-2027-01-03-2@7steammanager\r\n/);
  assert.match(ics, /DTSTART:20270103T180000Z\r\n/);
  assert.match(ics, /DTEND:20270103T190000Z\r\n/);
  assert.match(ics, /SUMMARY:A v B\r\n/);
  assert.match(ics, /SUMMARY:A 3-1 B\r\n/);
  assert.match(ics, /LOCATION:Trent Park\\, Pitch 9\\, back\r\n/);
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 1, 'a reminder on the upcoming match only');
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines are folded at 75 bytes');
});
