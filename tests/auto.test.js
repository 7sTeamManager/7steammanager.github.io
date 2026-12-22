import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pickerTeams, suggestTeam, currentDivision, leagueMatches, weeklyMatches, mergeFixtures, withRegulars,
  repairLineup, sameLineup, whatNeedsYou, groupMessage, resultMessage, seasonStart, tablePlace, isAutoId, versus,
} from '../site/auto.js';
import { normaliseFixture, formationCounts, suggestLineup } from '../site/logic.js';

const m = (id, date, h, a, extra = {}) => ({ id, date, time: '18:00', pitch: 'Pitch 9', h, a, ...extra });
const DATA = { divisions: [
  { id: 'd1', league: 'Trent Park Sunday 7s', season: 'Season 7', division: 'Division One', format: 7, live: true, url: 'https://x/d1',
    teams: { 1: 'GREAT AGE FC', 2: 'BOVAHOLICS', 3: 'VOID FC' },
    table: [{ t: '1', p: 4, w: 3, d: 1, l: 0, f: 26, a: 18, gd: 8, pts: 10 }, { t: '2', p: 4, w: 3, d: 0, l: 1, f: 21, a: 10, gd: 11, pts: 9 }],
    matches: [m('10', '2026-12-13', '1', '2', { hg: 5, ag: 5 }), m('11', '2026-12-20', '3', '1', { hg: 6, ag: 7 }), m('12', '2027-01-03', '1', '2'), m('13', '2027-01-10', '3', '1', { time: '21:00' }), m('14', '2027-01-10', '2', '3')] },
  { id: 'd2', league: 'Trent Park Sunday 7s', season: 'Season 7', division: 'Division Two', format: 7, live: true, url: 'https://x/d2', teams: { 8: 'DA OPPS', 9: 'MOB CF' }, table: [], matches: [m('20', '2027-01-03', '8', '9')] },
  { id: 'd5', league: 'Trent Park 5s', season: 'Season 2', division: 'One', format: 5, live: true, url: 'https://x/d5', teams: { 1: 'GREAT AGE FC' }, table: [], matches: [m('50', '2027-01-05', '1', '7')] },
  { id: 'd0', league: 'Trent Park NXT 7s', season: 'Season 6', division: 'Div 1', format: 7, live: false, url: 'https://x/d0', teams: { 1: 'GREAT AGE FC', 4: 'OLD BOYS' }, table: [], matches: [m('5', '2026-10-04', '1', '4', { hg: 2, ag: 3 })] },
] };
const LINK = { team: '1', name: 'GREAT AGE FC' };
const TODAY = '2026-12-22';
const saved = (list) => list.map(normaliseFixture);

test('the picker offers this season’s teams for the team’s format', () => {
  const p = pickerTeams(DATA, 7, TODAY);
  assert.deepEqual(p.map((g) => [g.label, g.teams.map((t) => t.name)]), [
    ['Division One, Trent Park Sunday 7s', ['BOVAHOLICS', 'GREAT AGE FC', 'VOID FC']],
    ['Division Two, Trent Park Sunday 7s', ['DA OPPS', 'MOB CF']],
  ]);
  assert.deepEqual(pickerTeams(DATA, 11, TODAY), []);
  assert.deepEqual(pickerTeams(null, 7, TODAY), []);
});

test('when a new season is up while the last one is just over, only the new one is offered', () => {
  const s8 = { ...DATA.divisions[0], id: 'd8', season: 'Season 8', teams: { 1: 'GREAT AGE FC' }, matches: [m('80', '2027-04-04', '1', '2')] };
  assert.deepEqual(pickerTeams({ divisions: [s8, ...DATA.divisions] }, 7, '2027-01-12').map((g) => g.teams.length), [1]);
  assert.equal(currentDivision({ divisions: [...DATA.divisions, s8] }, LINK, 7).season, 'Season 8', 'and a linked team moves over by itself');
});

test('a team name that matches one in the league is suggested, whatever the capitals or "FC"', () => {
  assert.equal(suggestTeam(DATA, 7, 'Great Age', TODAY)?.id, '1');
  assert.equal(suggestTeam(DATA, 7, 'Da Opps F.C.', TODAY)?.id, '8');
  assert.equal(suggestTeam(DATA, 7, 'Rootz Rovers', TODAY), null);
  assert.equal(suggestTeam(DATA, 7, '', TODAY), null);
});

test('league matches are seen from our side, home or away, across seasons but only our format', () => {
  const list = leagueMatches(DATA, LINK, 7);
  assert.deepEqual(list.map((x) => [x.id, x.opponent, x.score && [x.score.gf, x.score.ga]]), [
    ['lg-2026-10-04-5', 'OLD BOYS', [2, 3]],
    ['lg-2026-12-13-10', 'BOVAHOLICS', [5, 5]],
    ['lg-2026-12-20-11', 'VOID FC', [7, 6]],
    ['lg-2027-01-03-12', 'BOVAHOLICS', null],
    ['lg-2027-01-10-13', 'VOID FC', null],
  ]);
  assert.deepEqual([list[4].time, list[4].venue, list[4].source], ['21:00', 'Trent Park, Pitch 9', 'league']);
  assert.deepEqual(leagueMatches(DATA, null, 7), []);
  assert.deepEqual(leagueMatches(null, LINK, 7), []);
});

test('the current season, its start and our place in the table', () => {
  assert.equal(currentDivision(DATA, LINK, 7).id, 'd1');
  assert.equal(seasonStart(DATA, LINK, 7), '2026-12-13');
  assert.equal(seasonStart(DATA, null, 7), '');
  assert.deepEqual(tablePlace(DATA, LINK, 7), { place: 1, of: 2, pts: 10 });
  assert.equal(tablePlace(DATA, { team: '3', name: 'VOID FC' }, 7), null);
});

test('a weekly slot makes the next four matches, starting today if today is the day', () => {
  const w = weeklyMatches({ day: 0, time: '10:00', venue: 'Powerleague' }, '2026-12-22');
  assert.deepEqual(w.map((x) => x.id), ['wk-2026-12-27', 'wk-2027-01-03', 'wk-2027-01-10', 'wk-2027-01-17']);
  assert.deepEqual([w[0].time, w[0].venue, w[0].opponent, w[0].source], ['10:00', 'Powerleague', 'Opponent to be confirmed', 'weekly']);
  assert.equal(weeklyMatches({ day: 2, time: '10:00', venue: '' }, '2026-12-22')[0].date, '2026-12-22');
  assert.deepEqual(weeklyMatches(null, '2026-12-22'), []);
});

test('league matches pick up what the team saved: replies, lineup, scorers', () => {
  const auto = leagueMatches(DATA, LINK, 7);
  const list = mergeFixtures(saved([
    { id: 'lg-2027-01-03-12', availability: { a: 'in' } },
    { id: 'lg-2026-12-20-11', availability: { a: 'in' }, result: { gf: 1, ga: 0, scorers: { a: 1 }, assists: {} } },
  ]), auto);
  const next = list.find((f) => f.id === 'lg-2027-01-03-12');
  assert.deepEqual([next.opponent, next.date, next.availability, next.result], ['BOVAHOLICS', '2027-01-03', { a: 'in' }, null]);
  const played = list.find((f) => f.id === 'lg-2026-12-20-11');
  assert.deepEqual(played.result, { gf: 7, ga: 6, scorers: { a: 1 }, assists: {} }, 'the league’s score, our scorers');
  assert.equal(played.leagueScore, true);
  assert.equal(list.length, 5);
});

test('a match typed in by hand on a league day is the same match', () => {
  const list = mergeFixtures(saved([{ id: 'abc', date: '2026-12-20', time: '19:00', opponent: 'Void', venue: 'TP', availability: { a: 'in' }, result: { gf: 7, ga: 6, scorers: { a: 4 }, assists: {} } }]), leagueMatches(DATA, LINK, 7));
  const day = list.filter((f) => f.date === '2026-12-20');
  assert.equal(day.length, 1);
  assert.deepEqual([day[0].id, day[0].opponent, day[0].result.scorers], ['abc', 'VOID FC', { a: 4 }]);
});

test('friendlies typed in by hand stay, and are never replaced by a weekly match', () => {
  const list = mergeFixtures(saved([{ id: 'f1', date: '2026-12-27', opponent: 'Friends XI' }]), weeklyMatches({ day: 0, time: '10:00', venue: 'X' }, TODAY));
  assert.deepEqual(list.map((f) => [f.date, f.opponent]), [
    ['2026-12-27', 'Friends XI'], ['2027-01-03', 'Opponent to be confirmed'], ['2027-01-10', 'Opponent to be confirmed'], ['2027-01-17', 'Opponent to be confirmed'],
  ]);
});

test('a weekly match keeps the manager’s own details, and one marked off is set aside', () => {
  const auto = weeklyMatches({ day: 0, time: '10:00', venue: 'X' }, TODAY);
  const list = mergeFixtures(saved([
    { id: 'wk-2026-12-27', off: true },
    { id: 'wk-2027-01-03', date: '2027-01-03', time: '11:30', opponent: 'Real Ale Madrid', venue: 'Y', availability: { a: 'out' } },
  ]), auto);
  assert.equal(list.find((f) => f.id === 'wk-2026-12-27').off, true);
  const f = list.find((x) => x.id === 'wk-2027-01-03');
  assert.deepEqual([f.time, f.opponent, f.venue, f.availability], ['11:30', 'Real Ale Madrid', 'Y', { a: 'out' }]);
});

test('a weekly match can be moved to another day', () => {
  const list = mergeFixtures(saved([{ id: 'wk-2026-12-27', date: '2026-12-28', time: '10:00', opponent: 'Real Ale Madrid' }]), weeklyMatches({ day: 0, time: '10:00', venue: 'X' }, TODAY));
  assert.deepEqual(list.map((f) => f.date), ['2026-12-28', '2027-01-03', '2027-01-10', '2027-01-17']);
});

test('last week’s weekly match stays if someone replied to it, taking its day from its id', () => {
  const [f] = mergeFixtures(saved([{ id: 'wk-2026-12-20', availability: { a: 'in' } }]), []);
  assert.deepEqual([f.date, f.opponent], ['2026-12-20', 'Opponent to be confirmed']);
});

test('replies for a league match that moved to another day don’t linger', () => {
  const list = mergeFixtures(saved([{ id: 'lg-2027-01-02-12', date: '2027-01-02', opponent: 'BOVAHOLICS', availability: { a: 'in' } }]), leagueMatches(DATA, LINK, 7));
  assert.equal(list.some((f) => f.id === 'lg-2027-01-02-12'), false);
  assert.deepEqual(list.find((f) => f.date === '2027-01-03').availability, {});
});

test('with no league data (offline), saved league matches still show if they carry their details', () => {
  const list = mergeFixtures(saved([
    { id: 'lg-2027-01-03-12', date: '2027-01-03', opponent: 'BOVAHOLICS', availability: { a: 'in' } },
    { id: 'lg-2027-01-10-13', availability: { a: 'in' } },
  ]), []);
  assert.deepEqual(list.map((f) => f.id), ['lg-2027-01-03-12']);
});

test('automatic ids are recognised', () => {
  assert.deepEqual(['lg-2027-01-03-12', 'wk-2027-01-03', 'abc123', 'lg-x'].map(isAutoId), [true, true, false, false]);
});

// ---------- replies and lineups ----------

const P = (id, pos, extra = {}) => ({ id, name: id.toUpperCase(), pos, rating: 3, ...extra });

test('"in every week" counts from the day it was ticked, unless they said otherwise', () => {
  const players = [P('a', 'GK', { regular: '2026-12-22' }), P('b', 'DEF', { regular: '2026-12-22' }), P('c', 'MID')];
  const [past, next] = withRegulars([{ date: '2026-12-20', availability: {} }, { date: '2027-01-03', availability: { b: 'out' } }], players);
  assert.deepEqual(past.availability, {});
  assert.deepEqual(next.availability, { a: 'in', b: 'out' });
  assert.deepEqual(next.assumed, ['a']);
});

const COUNTS = formationCounts('2-3-1');
const squad = [P('gk', 'GK'), P('d1', 'DEF'), P('d2', 'DEF'), P('m1', 'MID'), P('m2', 'MID'), P('m3', 'MID'), P('f1', 'FWD'), P('s1', 'DEF'), P('s2', 'FWD')];
const allIn = Object.fromEntries(squad.map((p) => [p.id, 'in']));
const base = suggestLineup(squad, allIn, COUNTS, 5);

test('a saved lineup nobody has dropped out of is shown exactly as saved', () => {
  assert.ok(sameLineup(repairLineup(base, squad, allIn, COUNTS, 5), base));
});

test('someone dropping out is replaced from the bench, their own position first', () => {
  const fixed = repairLineup(base, squad, { ...allIn, d1: 'out' }, COUNTS, 5);
  const defs = fixed.slots.filter((s) => s.pos === 'DEF').map((s) => s.id).sort();
  assert.deepEqual(defs, ['d2', 's1']);
  assert.equal(fixed.slots.some((s) => s.offPos), false);
  assert.deepEqual(fixed.subs, ['s2']);
});

test('with no natural cover the gap is filled and flagged; a late "in" joins the bench', () => {
  const fixed = repairLineup(base, squad, { ...allIn, gk: 'out' }, COUNTS, 5);
  const gk = fixed.slots.find((s) => s.pos === 'GK');
  assert.ok(gk.id && gk.offPos);
  const late = [...squad, P('new', 'MID')];
  assert.ok(repairLineup(base, late, { ...allIn, new: 'in' }, COUNTS, 5).subs.includes('new'));
});

test('no saved lineup, or one for another formation, falls back to a fresh one', () => {
  assert.equal(repairLineup(undefined, squad, allIn, COUNTS, 5).slots.filter((s) => s.id).length, 7);
  assert.equal(repairLineup(base, squad, allIn, formationCounts('3-2-1'), 5).slots.filter((s) => s.pos === 'DEF').length, 3);
});

// ---------- what needs the manager, and messages ----------

const fx = (o) => ({ id: 'x', date: '2027-01-03', time: '18:00', opponent: 'BOVAHOLICS', venue: 'Trent Park, Pitch 9', availability: {}, result: null, source: 'league', ...o });
const needs = (fixtures, players = squad, today = '2027-01-01') => whatNeedsYou({ fixtures, players, team: { format: 7 } }, today).map((n) => [n.key, n.text]);

test('nothing to do when the next match has a full team and everyone has replied', () => {
  assert.deepEqual(needs([fx({ availability: allIn })]), []);
});

test('it asks who scored after a win, once, and not for a 0-0 or an old match', () => {
  const played = (o) => fx({ id: 'p', date: '2026-12-27', opponent: 'VOID FC', result: { gf: 7, ga: 6, scorers: {}, assists: {}, ...o } });
  const next = fx({ availability: allIn });
  assert.deepEqual(needs([played(), next]), [['scorers', 'Who scored your 7 against VOID FC?']]);
  assert.deepEqual(needs([played({ gf: 1 }), next]), [['scorers', 'Who scored your goal against VOID FC?']]);
  assert.deepEqual(needs([played({ scorers: { f1: 7 } }), next]), []);
  assert.deepEqual(needs([played({ gf: 0 }), next]), []);
  assert.deepEqual(needs([played(), next], squad, '2027-01-08'), []);
});

test('it asks for the score only where the league won’t supply it', () => {
  const past = (source) => fx({ id: 'p', date: '2026-12-30', opponent: 'Friends XI', source });
  assert.deepEqual(needs([past('own'), fx({ availability: allIn })]), [['score', 'How did you get on against Friends XI?']]);
  assert.deepEqual(needs([past('league'), fx({ availability: allIn })]), []);
});

test('it says when you are short, or who hasn’t replied, in the week before a match', () => {
  const five = { gk: 'in', d1: 'in', d2: 'in', m1: 'in', m2: 'in' };
  assert.deepEqual(needs([fx({ availability: five })]), [['short', '2 short for Sunday. 4 haven’t replied.']]);
  const eight = { ...allIn }; delete eight.s2;
  assert.deepEqual(needs([fx({ availability: eight })]), [['replies', '1 hasn’t replied for Sunday.']]);
  assert.deepEqual(needs([fx({ availability: five })], squad, '2026-12-20'), [], 'two weeks out is too early to nag');
  assert.deepEqual(needs([fx({ availability: five })], []), [], 'no squad yet: the page says that already');
});

test('the group message says what is needed and links to the replies', () => {
  const text = groupMessage({ team: { name: 'Great Age', format: 7 }, fx: fx({ availability: { gk: 'in', d1: 'in', d2: 'maybe', m1: 'out' } }), players: squad, lineup: base, link: 'https://site/?team=1&in=K', today: '2026-12-29' });
  assert.equal(text, [
    'Great Age v BOVAHOLICS', 'Sunday 3 January, 18:00, Trent Park, Pitch 9', '',
    '2 in, 1 maybe. We need 5 more.', 'Still to reply: M2, M3, F1, S1, S2.', '', 'In or out? Tap here: https://site/?team=1&in=K',
  ].join('\n'));
});

test('with no opponent yet, nothing says "v Opponent to be confirmed"', () => {
  const tbc = fx({ opponent: 'Opponent to be confirmed', source: 'weekly' });
  assert.equal(versus(tbc), 'Opponent to be confirmed');
  assert.equal(versus(fx({})), 'vs BOVAHOLICS');
  const text = groupMessage({ team: { name: 'Fives', format: 7 }, fx: tbc, players: squad, lineup: base, link: '', today: '2026-12-29' });
  assert.match(text, /^Fives: next match\nSunday 3 January/);
  assert.match(text, /\n\nWho’s in\? We need 7\.\nStill to reply:/, 'and an untouched match asks rather than says "0 in"');
  assert.deepEqual(needs([{ ...tbc, id: 'p', date: '2026-12-30' }, fx({ availability: allIn })]), [['score', 'How did Wednesday’s match go?']]);
  assert.equal(resultMessage({ team: { name: 'Fives' }, fx: { ...tbc, result: { gf: 3, ga: 2, scorers: {}, assists: {} } }, players: squad, place: null, link: '' }), 'Full time: Fives 3-2');
});

test('the day before, with a full side, it sends the team', () => {
  const text = groupMessage({ team: { name: 'Great Age', format: 7 }, fx: fx({ availability: allIn }), players: squad, lineup: base, link: 'https://site/', today: '2027-01-02' });
  assert.match(text, /^Great Age v BOVAHOLICS\nTomorrow, 18:00, Trent Park, Pitch 9\n\nStarting: GK \(GK\), D1, D2, M1, M2, M3, F1\.\nBench: S1, S2\.\n\nCan’t make it any more\? Tap here: https:\/\/site\/$/);
});

test('without a link the message still reads properly', () => {
  const text = groupMessage({ team: { name: '', format: 7 }, fx: fx({ time: '', venue: '', availability: allIn }), players: squad, lineup: base, link: '', today: '2027-01-03' });
  assert.match(text, /^BOVAHOLICS\nToday\n\nStarting:/);
  assert.doesNotMatch(text, /Tap here/);
  const early = groupMessage({ team: { name: '', format: 7 }, fx: fx({}), players: squad, lineup: base, link: '', today: '2026-12-29' });
  assert.match(early, /In or out\? Reply here\.$/);
});

test('the result message has the score, scorers and our place', () => {
  const played = fx({ opponent: 'VOID FC', result: { gf: 7, ga: 6, scorers: { f1: 3, m1: 1 }, assists: {} } });
  assert.equal(resultMessage({ team: { name: 'Great Age' }, fx: played, players: squad, place: { place: 1, of: 8, pts: 10 }, link: 'https://site/' }),
    'Full time: Great Age 7-6 VOID FC\nGoals: F1 3, M1.\nWe’re 1st of 8 with 10 points.\n\nhttps://site/');
  assert.equal(resultMessage({ team: { name: 'Great Age' }, fx: { ...played, result: { gf: 0, ga: 1, scorers: {}, assists: {} } }, players: squad, place: null, link: '' }), 'Full time: Great Age 0-1 VOID FC');
});
