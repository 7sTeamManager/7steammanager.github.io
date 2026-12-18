import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTeam, watchMyTeams, rememberTeam } from '../site/teams.js';
import { createFakeDb } from './fake-db.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const user = { uid: 'u1', email: 'Coach@X.com', displayName: 'Coach' };

test('createTeam saves the team, makes the creator its manager and lists it under My teams', async () => {
  const fake = createFakeDb();
  const r = await createTeam(fake.db, user, { name: ' Rootz FC ', format: '11' });
  assert.equal(r.ok, true);
  const team = fake.docs.get(`teams/${r.id}`);
  assert.equal(team.name, 'Rootz FC');
  assert.equal(team.format, 11);
  assert.equal(team.formation, '4-4-2');
  assert.equal(team.bench, 7);
  assert.equal(team.ownerUid, 'u1');
  assert.deepEqual(fake.docs.get(`teams/${r.id}/private/access`), { ownerEmail: 'coach@x.com', managers: ['coach@x.com'] });
  assert.deepEqual(fake.docs.get('users/u1').teams[r.id], { name: 'Rootz FC', format: 11, badge: '' });
});

test('createTeam refuses a blank name and writes nothing', async () => {
  const fake = createFakeDb();
  assert.deepEqual(await createTeam(fake.db, user, { name: '  ', format: 7 }), { ok: false, error: 'Enter a team name' });
  assert.equal(fake.docs.size, 0);
});

test('createTeam reports a refused save', async () => {
  const fake = createFakeDb();
  fake.ctl.failNext = { code: 'invalid_argument', message: 'denied' };
  const r = await createTeam(fake.db, user, { name: 'A', format: 7 });
  assert.equal(r.ok, false);
  assert.match(r.error, /couldn.t create/i);
});

test('watchMyTeams lists my teams by name, and rememberTeam adds one', async () => {
  const fake = createFakeDb();
  let list = null;
  watchMyTeams(fake.db, 'u1', (l) => { list = l; });
  await tick();
  assert.deepEqual(list, []);
  await rememberTeam(fake.db, 'u1', 'b', { name: 'Zulu 5s', format: 5 });
  await rememberTeam(fake.db, 'u1', 'a', { name: 'Alpha', format: 7 });
  await tick();
  assert.deepEqual(list, [{ id: 'a', name: 'Alpha', format: 7, badge: '' }, { id: 'b', name: 'Zulu 5s', format: 5, badge: '' }]);
});

test('My teams carries each team\'s badge', async () => {
  const fake = createFakeDb();
  let list = null;
  watchMyTeams(fake.db, 'u1', (l) => { list = l; });
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  await rememberTeam(fake.db, 'u1', 'a', { name: 'Alpha', format: 7, badge: PNG });
  await tick();
  assert.equal(list[0].badge, PNG);
});
