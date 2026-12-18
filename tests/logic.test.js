import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  POSITIONS, FORMATION, escapeHtml, cleanPlayer, cleanResult, nextAvailability,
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
