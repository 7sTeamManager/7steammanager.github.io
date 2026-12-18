import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../site/store.js';
import { createFakeDb } from './fake-db.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const cloud = (fake) => ({ getClaude: () => ({ use: async (n) => (n === 'db' ? fake.db : null) }), waitMs: 1, timeoutMs: 200 });

test('falls back to this browser when there is no claude runtime, and keeps data', async () => {
  const storage = memoryStorage();
  const s1 = createStore(() => {}, { getClaude: () => undefined, storage, waitMs: 1 });
  await s1.started;
  assert.equal(s1.state.mode, 'local');
  assert.match(s1.state.note, /this browser/);
  const id = await s1.savePlayer(null, { name: 'Kai', pos: 'FWD', rating: 5 });
  assert.equal(s1.state.players[0].name, 'Kai');

  const s2 = createStore(() => {}, { getClaude: () => undefined, storage, waitMs: 1 });
  await s2.started;
  assert.deepEqual(s2.state.players.map((p) => [p.id, p.name]), [[id, 'Kai']]);
});

test('cloud mode saves a player at players/<id> and shows it from the snapshot', async () => {
  const fake = createFakeDb();
  let renders = 0;
  const s = createStore(() => renders++, { ...cloud(fake), storage: memoryStorage() });
  await s.started;
  const id = await s.savePlayer(null, { name: 'Tariq', pos: 'MID', rating: 5 });
  await tick();
  assert.equal(s.state.mode, 'cloud');
  assert.equal(fake.docs.get(`players/${id}`).name, 'Tariq');
  assert.deepEqual(s.state.players.map((p) => p.name), ['Tariq']);
  assert.ok(renders > 0);
});

test('availability is merged into the fixture, not overwritten', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started;
  const fid = await s.saveFixture(null, { date: '2026-12-20', time: '10:00', opponent: 'X', venue: 'Trent Park', availability: { a: 'in' }, result: null });
  await Promise.all([s.setAvailability(fid, 'b', 'maybe'), s.setAvailability(fid, 'c', 'out')]);
  assert.deepEqual(fake.docs.get(`fixtures/${fid}`).availability, { a: 'in', b: 'maybe', c: 'out' });
  assert.deepEqual(fake.ctl.writes.filter(([op]) => op === 'update').length, 2);
});

test('editing a sample record makes it yours', async () => {
  const fake = createFakeDb();
  fake.docs.set('players/s1', { name: 'Sample', pos: 'GK', rating: 3, sample: true, added: '2026-12-01T00:00:00.000Z' });
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started; await tick();
  await s.savePlayer('s1', { name: 'Kwame', pos: 'GK', rating: 4 });
  const saved = fake.docs.get('players/s1');
  assert.equal(saved.sample, undefined);
  assert.equal(saved.added, '2026-12-01T00:00:00.000Z');
});

test('a refused write turns the page read-only', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started;
  fake.ctl.failNext = { code: 'invalid_argument', message: 'no write access' };
  assert.equal(await s.savePlayer(null, { name: 'A', pos: 'MID', rating: 3 }), null);
  assert.equal(s.state.readOnly, true);
  assert.equal(await s.savePlayer(null, { name: 'B', pos: 'MID', rating: 3 }), null);
});

test('a failed write for another reason keeps editing on and says so', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started;
  fake.ctl.failNext = { code: 'unavailable', message: 'blip' };
  assert.equal(await s.deletePlayer('x'), false);
  assert.equal(s.state.readOnly, false);
  assert.match(s.state.note, /couldn.t save/i);
});

test('a slow database falls back to this browser, then switches when it answers', async () => {
  const fake = createFakeDb();
  fake.docs.set('players/p1', { name: 'Saved', pos: 'MID', rating: 3 });
  const slowClaude = { use: () => new Promise((r) => setTimeout(() => r(fake.db), 60)) };
  const s = createStore(() => {}, { getClaude: () => slowClaude, storage: memoryStorage(), waitMs: 1, timeoutMs: 20 });
  await tick(35);
  assert.equal(s.state.mode, 'local');
  assert.match(s.state.note, /can.t reach/i);
  await tick(60);
  assert.equal(s.state.mode, 'cloud');
  assert.deepEqual(s.state.players.map((p) => p.name), ['Saved']);
});

test('team name is saved to settings/team', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started;
  await s.saveTeamName('  Rootz Rovers ');
  await tick();
  assert.equal(fake.docs.get('settings/team').name, 'Rootz Rovers');
  assert.equal(s.state.team.name, 'Rootz Rovers');
});

test('malformed records from the database are repaired before the page sees them', async () => {
  const fake = createFakeDb();
  fake.docs.set('players/p1', { name: 5, pos: '<x>', rating: 'lots' });
  fake.docs.set('fixtures/f1', { opponent: 'X', result: { gf: 'x', ga: 1 } });
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started; await tick();
  assert.deepEqual(s.state.players, [{ id: 'p1', name: '5', pos: 'MID', rating: 3 }]);
  assert.equal(s.state.fixtures[0].date, '');
  assert.equal(s.state.fixtures[0].result, null);
});

test('setEditable switches editing on and off', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, { ...cloud(fake), storage: memoryStorage() });
  await s.started; await tick();
  s.setEditable(false, 'View only.');
  assert.equal(s.state.readOnly, true);
  assert.equal(s.state.note, 'View only.');
  assert.equal(await s.savePlayer(null, { name: 'A', pos: 'MID', rating: 3 }), null);
  s.setEditable(true, '');
  assert.equal(s.state.readOnly, false);
  assert.ok(await s.savePlayer(null, { name: 'A', pos: 'MID', rating: 3 }));
});

test('a database that refuses reads still shows the page, with a note', async () => {
  const fake = createFakeDb();
  fake.ctl.failListen = { code: 'invalid_argument', message: 'rules deny reads' };
  let renders = 0;
  const s = createStore(() => renders++, { ...cloud(fake), storage: memoryStorage() });
  await s.started; await tick();
  assert.notEqual(s.state.mode, 'loading');
  assert.match(s.state.note, /connection/i);
  assert.deepEqual(s.state.players, []);
});

// ---------- Team pages ----------
const T = 'teams/t1';
const teamOpts = (fake) => ({
  ...cloud(fake), storage: memoryStorage(),
  paths: { players: `${T}/players`, fixtures: `${T}/fixtures`, team: T },
  privatePaths: { access: `${T}/private/access`, ratings: `${T}/private/ratings` },
});
function seedTeam(fake) {
  fake.docs.set(T, { name: 'Rootz FC', format: 11, ownerUid: 'u1' });
  fake.docs.set(`${T}/players/p1`, { name: 'Kai', pos: 'FWD' });
  fake.docs.set(`${T}/private/access`, { ownerEmail: 'owner@x.com', managers: ['owner@x.com', 'co@x.com'] });
  fake.docs.set(`${T}/private/ratings`, { ratings: { p1: 5 } });
}

test('team mode reads the team from its own paths', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  fake.docs.set('players/other', { name: 'Not mine', pos: 'MID' });
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  assert.deepEqual(s.state.players.map((p) => p.name), ['Kai']);
  assert.deepEqual(s.state.team, { name: 'Rootz FC', format: 11, formation: '4-4-2', bench: 7, ownerUid: 'u1' });
  assert.equal(s.state.teamMissing, false);
});

test('a link to a team that does not exist is flagged', async () => {
  const fake = createFakeDb();
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  assert.equal(s.state.teamMissing, true);
});

test('team mode is view-only until a manager signs in', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  assert.equal(s.state.readOnly, true);
  assert.match(s.state.note, /View only/);
  s.setUser({ uid: 'u2', email: 'CO@x.com' }); await tick();
  assert.equal(s.state.readOnly, false);
  s.setUser({ uid: 'u3', email: 'someone@x.com' }); await tick();
  assert.equal(s.state.readOnly, true);
  s.setUser(null); await tick();
  assert.equal(s.state.readOnly, true);
});

test('ratings come from the private doc and are saved there, not on the player', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  assert.equal(s.state.players[0].rating, 3, 'visitors get the default rating');
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  assert.equal(s.state.players[0].rating, 5);
  const id = await s.savePlayer(null, { name: 'Mo', pos: 'MID', rating: 4 }); await tick();
  assert.equal(fake.docs.get(`${T}/players/${id}`).rating, undefined);
  assert.equal(fake.docs.get(`${T}/private/ratings`).ratings[id], 4);
  assert.equal(s.state.players.find((p) => p.id === id).rating, 4);
});

test('saveTeam keeps the owner when renaming or changing format', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  await s.saveTeam({ name: 'Rootz United', format: 7, formation: '3-2-1', bench: 4 }); await tick();
  assert.deepEqual(fake.docs.get(T), { name: 'Rootz United', format: 7, formation: '3-2-1', bench: 4, ownerUid: 'u1' });
  assert.equal(s.state.team.format, 7);
  await s.saveTeam({ format: 11 }); await tick();
  assert.equal(fake.docs.get(T).formation, '4-4-2', 'switching format resets a formation that no longer fits');
});

test('an availability tap can save the lineup with it', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  fake.docs.set(`${T}/fixtures/f1`, { date: '2026-12-20', time: '10:00', opponent: 'X', availability: { p9: 'maybe' } });
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  const lineup = { slots: [{ pos: 'FWD', id: 'p1', offPos: false }], subs: [] };
  await s.setAvailability('f1', 'p1', 'in', { lineup }); await tick();
  const f = fake.docs.get(`${T}/fixtures/f1`);
  assert.deepEqual(f.availability, { p9: 'maybe', p1: 'in' });
  assert.deepEqual(f.lineup, lineup);
});

test('managers are saved to the private access doc', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  assert.deepEqual(s.state.access.managers, ['owner@x.com', 'co@x.com']);
  await s.saveAccess({ ownerEmail: 'owner@x.com', managers: ['owner@x.com'] }); await tick();
  assert.deepEqual(fake.docs.get(`${T}/private/access`).managers, ['owner@x.com']);
});

test('an availability tap shows at once, before the database answers', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  fake.docs.set(`${T}/fixtures/f1`, { date: '2026-12-20', time: '10:00', opponent: 'X', availability: {} });
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  const pending = s.setAvailability('f1', 'p1', 'in');
  assert.equal(s.state.fixtures[0].availability.p1, 'in');
  await pending;
});

test('saveTeam can add and remove a badge', async () => {
  const fake = createFakeDb(); seedTeam(fake);
  const s = createStore(() => {}, teamOpts(fake));
  await s.started; await tick();
  s.setUser({ uid: 'u1', email: 'owner@x.com' }); await tick();
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  await s.saveTeam({ badge: PNG }); await tick();
  assert.equal(fake.docs.get(T).badge, PNG);
  assert.equal(s.state.team.badge, PNG);
  await s.saveTeam({ badge: '' }); await tick();
  assert.equal('badge' in fake.docs.get(T), false);
  assert.equal(fake.docs.get(T).ownerUid, 'u1');
});
