import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  POSITIONS, FORMATION, escapeHtml, cleanPlayer, cleanResult, nextAvailability,
  availabilitySummary, suggestLineup, nextFixture,
  splitTeams, teamRecord, playerStats,
  normalisePlayer, normaliseFixture,
} from '../site/logic.js';

// ---------- Task 1: validation helpers ----------

test('positions and formation are fixed for 7-a-side', () => {
  assert.deepEqual(POSITIONS, ['GK', 'DEF', 'MID', 'FWD']);
  assert.deepEqual(FORMATION, { GK: 1, DEF: 2, MID: 3, FWD: 1 });
});

test('cleanPlayer trims and collapses spaces in the name', () => {
  const r = cleanPlayer({ name: '  Kai   T ', pos: 'FWD', rating: 4 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.player, { name: 'Kai T', pos: 'FWD', rating: 4 });
});

test('cleanPlayer refuses an empty name', () => {
  assert.deepEqual(cleanPlayer({ name: '   ', pos: 'GK', rating: 3 }), { ok: false, error: 'Enter a name' });
});

test('cleanPlayer refuses a duplicate name unless editing that player', () => {
  const squad = [{ id: 'p1', name: 'Tariq Hussain', pos: 'MID', rating: 5 }];
  const dup = cleanPlayer({ name: 'tariq hussain', pos: 'MID', rating: 5 }, squad);
  assert.equal(dup.ok, false);
  assert.match(dup.error, /already in the squad/);
  assert.equal(cleanPlayer({ name: 'Tariq Hussain', pos: 'DEF', rating: 4 }, squad, 'p1').ok, true);
});

test('cleanPlayer defaults an unknown position to MID', () => {
  assert.equal(cleanPlayer({ name: 'A', pos: 'STRIKER', rating: 3 }).player.pos, 'MID');
});

test('cleanPlayer keeps the rating a whole number from 1 to 5', () => {
  assert.equal(cleanPlayer({ name: 'A', pos: 'MID', rating: '9' }).player.rating, 5);
  assert.equal(cleanPlayer({ name: 'A', pos: 'MID', rating: '0' }).player.rating, 1);
  assert.equal(cleanPlayer({ name: 'A', pos: 'MID', rating: 'x' }).player.rating, 3);
  assert.equal(cleanPlayer({ name: 'A', pos: 'MID', rating: '3.7' }).player.rating, 4);
});

test('cleanPlayer caps the name at 40 characters', () => {
  assert.equal(cleanPlayer({ name: 'x'.repeat(60), pos: 'MID', rating: 3 }).player.name.length, 40);
});

test('cleanResult turns typed numbers into whole numbers and drops zero entries', () => {
  assert.deepEqual(cleanResult({ gf: '3', ga: '1', scorers: { a: '2', b: 0 } }), {
    ok: true, result: { gf: 3, ga: 1, scorers: { a: 2 }, assists: {} },
  });
});

test('cleanResult refuses blank, negative or fractional scores', () => {
  for (const gf of ['', -1, 1.5, 'abc', null]) {
    assert.deepEqual(cleanResult({ gf, ga: 0 }), { ok: false, error: 'Enter the score as whole numbers' }, `gf=${gf}`);
  }
});

test('cleanResult refuses more scorer goals than the team scored', () => {
  const r = cleanResult({ gf: 2, ga: 0, scorers: { a: 2, b: 1 } });
  assert.equal(r.ok, false);
  assert.match(r.error, /more goals/i);
});

test('cleanResult refuses more assists than goals', () => {
  const r = cleanResult({ gf: 1, ga: 0, assists: { a: 1, b: 1 } });
  assert.equal(r.ok, false);
  assert.match(r.error, /more assists/i);
});

test('escapeHtml escapes markup characters', () => {
  assert.equal(escapeHtml('<b a="1">&\''), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(7), '7');
});

test('nextAvailability cycles in, maybe, out, in', () => {
  assert.equal(nextAvailability(undefined), 'in');
  assert.equal(nextAvailability('in'), 'maybe');
  assert.equal(nextAvailability('maybe'), 'out');
  assert.equal(nextAvailability('out'), 'in');
});

// ---------- Task 2: match day ----------

const pl = (id, pos, rating) => ({ id, name: id, pos, rating });
const allIn = (players) => Object.fromEntries(players.map((x) => [x.id, 'in']));
const ids = (lineup) => lineup.slots.map((s) => s.id);

test('availabilitySummary groups the squad and says how many are short of 7', () => {
  const squad = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => pl(id, 'MID', 3));
  const s = availabilitySummary(squad, { p1: 'in', p2: 'in', p3: 'maybe', p4: 'out', ghost: 'in' });
  assert.deepEqual(s, { in: ['p1', 'p2'], maybe: ['p3'], out: ['p4'], unknown: ['p5'], short: 5 });
});

test('availabilitySummary is never negative when more than 7 are in', () => {
  const squad = Array.from({ length: 9 }, (_, i) => pl('p' + i, 'MID', 3));
  assert.equal(availabilitySummary(squad, allIn(squad)).short, 0);
});

test('lineup fills natural positions best-first in a 2-3-1 shape', () => {
  const squad = [pl('g1', 'GK', 3), pl('d1', 'DEF', 4), pl('d2', 'DEF', 2), pl('d3', 'DEF', 5),
    pl('m1', 'MID', 5), pl('m2', 'MID', 2), pl('m3', 'MID', 4), pl('m4', 'MID', 3), pl('f1', 'FWD', 4)];
  const l = suggestLineup(squad, allIn(squad));
  assert.deepEqual(l.slots, [
    { pos: 'GK', id: 'g1', offPos: false },
    { pos: 'DEF', id: 'd3', offPos: false }, { pos: 'DEF', id: 'd1', offPos: false },
    { pos: 'MID', id: 'm1', offPos: false }, { pos: 'MID', id: 'm3', offPos: false }, { pos: 'MID', id: 'm4', offPos: false },
    { pos: 'FWD', id: 'f1', offPos: false },
  ]);
  assert.deepEqual(l.subs, ['d2', 'm2']);
});

test('lineup never picks players marked maybe or out', () => {
  const squad = [pl('g1', 'GK', 3), pl('d1', 'DEF', 5), pl('d2', 'DEF', 5), pl('m1', 'MID', 1)];
  const l = suggestLineup(squad, { g1: 'in', d1: 'maybe', d2: 'out', m1: 'in' });
  const picked = [...ids(l), ...l.subs];
  assert.ok(!picked.includes('d1') && !picked.includes('d2'));
});

test('lineup puts someone in goal when no GK is in', () => {
  const squad = [pl('d1', 'DEF', 5), pl('d2', 'DEF', 4), pl('d3', 'DEF', 1), pl('m1', 'MID', 5),
    pl('m2', 'MID', 4), pl('f1', 'FWD', 5), pl('f2', 'FWD', 3)];
  const l = suggestLineup(squad, allIn(squad));
  assert.deepEqual(l.slots[0], { pos: 'GK', id: 'd3', offPos: true });
  assert.deepEqual(l.slots[5], { pos: 'MID', id: 'f2', offPos: true });
  assert.deepEqual(l.subs, []);
});

test('lineup leaves null slots when short', () => {
  const squad = [pl('g1', 'GK', 3), pl('d1', 'DEF', 3), pl('m1', 'MID', 3), pl('f1', 'FWD', 3)];
  const l = suggestLineup(squad, allIn(squad));
  assert.deepEqual(ids(l), ['g1', 'd1', null, 'm1', null, null, 'f1']);
  assert.ok(l.slots.filter((s) => s.id === null).every((s) => s.offPos === false));
});

test('lineup fills a missing striker with the best spare player, flagged', () => {
  const squad = [pl('g1', 'GK', 3), pl('d1', 'DEF', 3), pl('d2', 'DEF', 3), pl('d3', 'DEF', 4),
    pl('m1', 'MID', 3), pl('m2', 'MID', 3), pl('m3', 'MID', 3), pl('m4', 'MID', 2)];
  const l = suggestLineup(squad, allIn(squad));
  assert.deepEqual(l.slots[6], { pos: 'FWD', id: 'd2', offPos: true });
  assert.deepEqual(l.subs, ['m4']);
});

test('nextFixture picks the earliest unplayed match from today on', () => {
  const fx = [
    { id: 'old', date: '2026-12-01', time: '10:00' },
    { id: 'played', date: '2026-12-19', time: '10:00', result: { gf: 1, ga: 0 } },
    { id: 'a', date: '2026-12-27', time: '10:00' },
    { id: 'b', date: '2026-12-20', time: '11:00' },
    { id: 'c', date: '2026-12-20', time: '09:30' },
  ];
  assert.equal(nextFixture(fx, '2026-12-18').id, 'c');
  assert.equal(nextFixture([{ id: 't', date: '2026-12-18', time: '' }], '2026-12-18').id, 't');
});

test('nextFixture returns null when nothing is coming up', () => {
  assert.equal(nextFixture([{ id: 'old', date: '2026-12-01', time: '10:00' }], '2026-12-18'), null);
  assert.equal(nextFixture([], '2026-12-18'), null);
});

// ---------- Task 3: teams and stats ----------

const total = (squad, list) => list.reduce((t, id) => t + squad.find((x) => x.id === id).rating, 0);

test('splitTeams makes two even sides', () => {
  const squad = [['a', 5], ['b', 4], ['c', 3], ['d', 3], ['e', 2], ['f', 1]].map(([id, r]) => pl(id, 'MID', r));
  const t = splitTeams(squad, squad.map((x) => x.id));
  assert.equal(t.ratingA, 9);
  assert.equal(t.ratingB, 9);
  assert.deepEqual([t.a.length, t.b.length], [3, 3]);
  assert.deepEqual([...t.a, ...t.b].sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(total(squad, t.a), t.ratingA);
});

test('splitTeams keeps sizes within one with an odd number', () => {
  const squad = [5, 4, 3, 2, 1].map((r, i) => pl('p' + i, 'MID', r));
  const t = splitTeams(squad, squad.map((x) => x.id));
  assert.deepEqual([t.a.length, t.b.length].sort(), [2, 3]);
});

test('splitTeams puts two keepers on opposite sides', () => {
  const squad = [pl('g1', 'GK', 2), pl('g2', 'GK', 3), pl('m1', 'MID', 5), pl('m2', 'MID', 4), pl('m3', 'MID', 1), pl('m4', 'MID', 1)];
  const t = splitTeams(squad, squad.map((x) => x.id));
  assert.equal(t.a.filter((id) => id.startsWith('g')).length, 1);
  assert.equal(t.b.filter((id) => id.startsWith('g')).length, 1);
});

test('splitTeams only uses the chosen players', () => {
  const squad = [pl('a', 'MID', 3), pl('b', 'MID', 3), pl('c', 'MID', 3)];
  const t = splitTeams(squad, ['a', 'c', 'ghost']);
  assert.deepEqual([...t.a, ...t.b].sort(), ['a', 'c']);
});

const played = (id, date, gf, ga, extra = {}) => ({ id, date, time: '10:00', result: { gf, ga, scorers: {}, assists: {} }, ...extra });

test('teamRecord adds up the season and lists form oldest first', () => {
  const fx = [
    played('f2', '2026-12-06', 1, 2), played('f1', '2026-11-29', 6, 3),
    { id: 'f4', date: '2026-12-20', time: '10:00' }, played('f3', '2026-12-13', 2, 2),
  ];
  assert.deepEqual(teamRecord(fx), {
    played: 3, won: 1, drawn: 1, lost: 1, gf: 9, ga: 7, gd: 2, points: 4, form: ['W', 'L', 'D'],
  });
});

test('teamRecord form shows only the last five', () => {
  const fx = [1, 2, 3, 4, 5, 6].map((d) => played('f' + d, `2026-10-0${d}`, d === 1 ? 0 : 2, 1));
  assert.deepEqual(teamRecord(fx).form, ['W', 'W', 'W', 'W', 'W']);
});

test('stats ignore players no longer in the squad', () => {
  const squad = [pl('a', 'MID', 3), pl('b', 'FWD', 3), pl('z', 'DEF', 3)];
  const fx = [
    { ...played('f1', '2026-11-29', 3, 0), availability: { a: 'in', b: 'in', c: 'in' }, result: { gf: 3, ga: 0, scorers: { a: 2, c: 1 }, assists: { b: 1 } } },
    { ...played('f2', '2026-12-06', 1, 1), availability: { a: 'out', b: 'in' }, result: { gf: 1, ga: 1, scorers: { b: 1 }, assists: {} } },
    { id: 'f3', date: '2026-12-20', time: '10:00', availability: { a: 'in' } },
  ];
  assert.deepEqual(playerStats(squad, fx), [
    { id: 'a', name: 'a', apps: 1, goals: 2, assists: 0 },
    { id: 'b', name: 'b', apps: 2, goals: 1, assists: 1 },
    { id: 'z', name: 'z', apps: 0, goals: 0, assists: 0 },
  ]);
});

// ---------- Final review: records read from storage ----------

test('normalisePlayer repairs a malformed stored player', () => {
  assert.deepEqual(normalisePlayer({ id: 'p1', name: 5, pos: '<x>', rating: 'lots', sample: true, added: 'a' }),
    { id: 'p1', name: '5', pos: 'MID', rating: 3, sample: true, added: 'a' });
  assert.equal(normalisePlayer({ id: 'p2', rating: 1e9 }).rating, 5);
  assert.equal(normalisePlayer({ id: 'p3' }).name, 'Unnamed player');
});

test('normaliseFixture repairs a malformed stored fixture', () => {
  assert.deepEqual(normaliseFixture({ id: 'f1', date: 20261220, availability: { a: 'in', b: 'yes', c: 'out' }, result: { gf: 'x', ga: 1 } }),
    { id: 'f1', date: '', time: '', opponent: 'Unknown opponent', venue: '', availability: { a: 'in', c: 'out' }, result: null });
  assert.deepEqual(normaliseFixture({ id: 'f2', date: '2026-12-20', time: '10:00', opponent: 'X', result: { gf: 2, ga: '1', scorers: { a: '2' } } }).result,
    { gf: 2, ga: 1, scorers: { a: 2 }, assists: {} });
});

// ---------- Team pages: formats, teams, managers, saved lineups ----------
import {
  FORMATS, formationRows, formationCounts, formationFor, cleanTeam, normaliseTeam, cleanEmail, addManager, removeManager, normaliseAccess,
} from '../site/logic.js';

test('each format has its formations, a default and a bench size', () => {
  assert.deepEqual(FORMATS[5].formations, ['1-2-1', '2-2', '2-1-1', '1-1-2', '3-1']);
  assert.deepEqual([FORMATS[5].default, FORMATS[5].bench], ['1-2-1', 3]);
  assert.deepEqual(FORMATS[7].formations, ['2-3-1', '3-2-1', '3-1-2', '2-1-2-1', '2-2-2', '1-3-2']);
  assert.deepEqual([FORMATS[7].default, FORMATS[7].bench], ['2-3-1', 5]);
  assert.deepEqual(FORMATS[11].formations, ['4-4-2', '4-3-3', '4-2-3-1', '4-5-1', '4-1-4-1', '4-4-1-1', '4-3-2-1', '4-1-2-1-2', '3-5-2', '3-4-3', '3-4-1-2', '5-3-2', '5-4-1']);
  assert.deepEqual([FORMATS[11].default, FORMATS[11].bench], ['4-4-2', 7]);
});

test('every formation fields the right number of outfield players', () => {
  for (const [size, f] of Object.entries(FORMATS)) {
    for (const name of f.formations) {
      const c = formationCounts(name);
      assert.equal(c.GK + c.DEF + c.MID + c.FWD, Number(size), `${size}-a-side ${name}`);
    }
  }
});

test('formationRows: back line defends, front line attacks, lines between are midfield', () => {
  assert.deepEqual(formationRows('4-2-3-1'), [
    { pos: 'GK', count: 1 }, { pos: 'DEF', count: 4 }, { pos: 'MID', count: 2 }, { pos: 'MID', count: 3 }, { pos: 'FWD', count: 1 }]);
  assert.deepEqual(formationRows('2-2'), [{ pos: 'GK', count: 1 }, { pos: 'DEF', count: 2 }, { pos: 'FWD', count: 2 }]);
  assert.deepEqual(formationCounts('3-5-2'), { GK: 1, DEF: 3, MID: 5, FWD: 2 });
});

test('formationFor falls back to the format default for a formation that does not fit', () => {
  assert.deepEqual(formationFor(11, '3-5-2'), { GK: 1, DEF: 3, MID: 5, FWD: 2 });
  assert.deepEqual(formationFor(7, '4-4-2'), { GK: 1, DEF: 2, MID: 3, FWD: 1 });
  assert.deepEqual(formationFor(11), { GK: 1, DEF: 4, MID: 4, FWD: 2 });
  assert.deepEqual(formationFor(5), { GK: 1, DEF: 1, MID: 2, FWD: 1 });
});

test('the bench takes the next best players, the rest are reserves', () => {
  const squad = Array.from({ length: 10 }, (_, i) => pl('p' + i, i === 0 ? 'GK' : 'MID', 10 - i));
  const l = suggestLineup(squad, allIn(squad), formationFor(7), 2);
  assert.equal(l.slots.length, 7);
  assert.deepEqual(l.subs, ['p7', 'p8']);
  assert.deepEqual(l.reserves, ['p9']);
  assert.deepEqual(suggestLineup(squad, allIn(squad), formationFor(7)).reserves, []);
});

test('an 11-a-side lineup has eleven spots in shape order', () => {
  const squad = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'MID'].map((pos, i) => pl('p' + i, pos, 3));
  const l = suggestLineup(squad, allIn(squad), formationFor(11));
  assert.deepEqual(l.slots.map((s) => s.pos), ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD']);
  assert.ok(l.slots.every((s) => s.id));
  assert.equal(l.subs.length, 1);
});

test('cleanTeam needs a name and keeps the format to 7 or 11', () => {
  assert.deepEqual(cleanTeam({ name: '  Rootz   FC ', format: '11' }), { ok: true, team: { name: 'Rootz FC', format: 11 } });
  assert.deepEqual(cleanTeam({ name: 'A', format: 9 }).team.format, 7);
  assert.deepEqual(cleanTeam({ name: 'A', format: '5' }).team.format, 5);
  assert.deepEqual(cleanTeam({ name: ' ', format: 7 }), { ok: false, error: 'Enter a team name' });
});

test('normaliseTeam repairs a stored team', () => {
  assert.deepEqual(normaliseTeam({ name: 5, format: '11', ownerUid: 'u1' }), { name: '5', format: 11, formation: '4-4-2', bench: 7, ownerUid: 'u1' });
  assert.deepEqual(normaliseTeam(undefined), { name: '', format: 7, formation: '2-3-1', bench: 5, ownerUid: '' });
  assert.deepEqual(normaliseTeam({ format: 5 }).formation, '1-2-1');
  assert.deepEqual(normaliseTeam({ format: 5 }).bench, 3);
  assert.deepEqual(normaliseTeam({ format: 11, formation: '3-5-2', bench: '7' }).formation, '3-5-2');
  assert.deepEqual(normaliseTeam({ format: 11, formation: '3-5-2', bench: '7' }).bench, 7);
  assert.deepEqual(normaliseTeam({ format: 7, formation: '4-4-2' }).formation, '2-3-1');
  assert.deepEqual(normaliseTeam({ format: 7, bench: 99 }).bench, 12);
});

test('cleanEmail lower-cases a valid address and rejects others', () => {
  assert.equal(cleanEmail('  Coach@Example.COM '), 'coach@example.com');
  assert.equal(cleanEmail('not an email'), null);
  assert.equal(cleanEmail(''), null);
});

const access = { ownerEmail: 'owner@x.com', managers: ['owner@x.com'] };

test('addManager adds a new email once', () => {
  assert.deepEqual(addManager(access, 'New@X.com'), { ok: true, access: { ownerEmail: 'owner@x.com', managers: ['owner@x.com', 'new@x.com'] } });
  assert.match(addManager(access, 'OWNER@x.com').error, /already a manager/);
  assert.equal(addManager(access, 'nope').error, 'Enter a valid email address');
});

test('addManager stops at 10 managers', () => {
  const full = { ownerEmail: 'owner@x.com', managers: ['owner@x.com', ...Array.from({ length: 9 }, (_, i) => `m${i}@x.com`)] };
  assert.match(addManager(full, 'eleven@x.com').error, /up to 10/);
});

test('removeManager never removes the team creator', () => {
  const two = { ownerEmail: 'owner@x.com', managers: ['owner@x.com', 'co@x.com'] };
  assert.deepEqual(removeManager(two, 'co@x.com'), { ok: true, access: access });
  assert.match(removeManager(two, 'owner@x.com').error, /created the team/);
});

test('normaliseAccess keeps the creator and tidies the list', () => {
  assert.deepEqual(normaliseAccess({ ownerEmail: 'Owner@x.com', managers: ['co@x.com', 'CO@x.com', 7] }),
    { ownerEmail: 'owner@x.com', managers: ['owner@x.com', 'co@x.com'] });
  assert.equal(normaliseAccess(null), null);
});

test('normaliseFixture keeps a valid saved lineup and repairs a bad one', () => {
  const base = { id: 'f', date: '2026-12-20', time: '10:00', opponent: 'X' };
  const good = normaliseFixture({ ...base, lineup: { slots: [{ pos: 'GK', id: 'a', offPos: false }, { pos: 'DEF', id: null, offPos: false }], subs: ['b'], reserves: ['c'] } });
  assert.deepEqual(good.lineup, { slots: [{ pos: 'GK', id: 'a', offPos: false }, { pos: 'DEF', id: null, offPos: false }], subs: ['b'], reserves: ['c'] });
  const bad = normaliseFixture({ ...base, lineup: { slots: [{ pos: 'STRIKER', id: 5 }], subs: 'x' } });
  assert.deepEqual(bad.lineup, { slots: [{ pos: 'MID', id: null, offPos: false }], subs: [], reserves: [] });
  assert.equal(normaliseFixture({ ...base, lineup: 'nope' }).lineup, undefined);
});

// ---------- Team badges ----------
import { validBadge, teamInitials } from '../site/logic.js';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('validBadge accepts small jpeg, png or webp data and nothing else', () => {
  assert.equal(validBadge(PNG), true);
  assert.equal(validBadge('data:image/webp;base64,UklGRg=='), true);
  assert.equal(validBadge('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(validBadge('https://example.com/a.png'), false);
  assert.equal(validBadge('data:image/png;base64,' + 'A'.repeat(30000)), false);
  assert.equal(validBadge(undefined), false);
});

test('normaliseTeam keeps a valid badge and drops a bad one', () => {
  assert.equal(normaliseTeam({ name: 'A', badge: PNG }).badge, PNG);
  assert.equal('badge' in normaliseTeam({ name: 'A', badge: 'javascript:alert(1)' }), false);
});

test('teamInitials makes a short crest from the name', () => {
  assert.equal(teamInitials('Rootz FC'), 'RF');
  assert.equal(teamInitials('arsenal'), 'AR');
  assert.equal(teamInitials('  north  london  united '), 'NL');
  assert.equal(teamInitials(''), '');
});

// ---------- autopilot fields on saved records ----------

test('a player can be "in every week" from a date; anything else is ignored', () => {
  assert.equal(normalisePlayer({ id: 'a', name: 'A', regular: '2026-12-22' }).regular, '2026-12-22');
  assert.equal('regular' in normalisePlayer({ id: 'a', name: 'A', regular: true }), false);
  assert.equal('regular' in normalisePlayer({ id: 'a', name: 'A', regular: '' }), false);
});

test('a match can be marked off or closed', () => {
  const f = normaliseFixture({ id: 'wk-2026-12-27', off: true, closed: true });
  assert.deepEqual([f.off, f.closed], [true, true]);
  assert.deepEqual(['off' in normaliseFixture({ id: 'x' }), 'closed' in normaliseFixture({ id: 'x' })], [false, false]);
});

test('a team can be linked to its league team, or have a weekly slot', () => {
  const t = normaliseTeam({ name: 'X', league: { team: 512, name: 'GREAT AGE FC', junk: 1 }, weekly: { day: '0', time: '10:00', venue: ' Trent Park ' } });
  assert.deepEqual(t.league, { team: '512', name: 'GREAT AGE FC' });
  assert.deepEqual(t.weekly, { day: 0, time: '10:00', venue: 'Trent Park' });
  const none = normaliseTeam({ name: 'X', league: { team: 'abc!' }, weekly: { day: 9, time: 'noon' } });
  assert.deepEqual(['league' in none, 'weekly' in none], [false, false]);
  assert.deepEqual(normaliseTeam({ weekly: { day: 3 } }).weekly, { day: 3, time: '', venue: '' });
});

test('"not in this league" is remembered', () => {
  assert.equal(normaliseTeam({ noLeague: true }).noLeague, true);
  assert.equal('noLeague' in normaliseTeam({}), false);
});

test('a match marked off is never the next match', () => {
  const list = [{ id: 'a', date: '2026-12-27', off: true }, { id: 'b', date: '2027-01-03' }];
  assert.equal(nextFixture(list, '2026-12-22').id, 'b');
});
