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
