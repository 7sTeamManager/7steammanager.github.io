// Checks firestore.rules against Firebase's own emulator. Runs in GitHub Actions:
//   npx firebase emulators:exec --only firestore --project demo-7s "node --test tests/rules/rules.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp, deleteField } from 'firebase/firestore';

const KEY = 'k'.repeat(24);
const MATCH = 'lg-2027-01-03-9145';
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-7s', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') } });
});
after(() => env?.cleanup());

const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const owner = () => as('u1', 'Owner@x.com');
const stranger = () => as('u9', 'nosy@x.com');
const anyone = () => env.unauthenticatedContext().firestore();

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'teams/t'), { name: 'Rootz', format: 7, formation: '2-3-1', bench: 5, ownerUid: 'u1' });
    await setDoc(doc(db, 'teams/t/private/access'), { ownerEmail: 'owner@x.com', managers: ['owner@x.com'] });
    await setDoc(doc(db, 'teams/t/private/ratings'), { ratings: { p1: 5 } });
    await setDoc(doc(db, 'teams/t/private/link'), { key: KEY, created: 'x' });
    await setDoc(doc(db, 'teams/t/players/p1'), { name: 'Kai', pos: 'FWD', added: 'x' });
    await setDoc(doc(db, 'teams/t/fixtures/f1'), { date: '2027-01-03', opponent: 'X', availability: { p1: 'in', p2: 'out' }, result: null });
    await setDoc(doc(db, 'teams/t2'), { name: 'Other', format: 7, formation: '2-3-1', bench: 5, ownerUid: 'u2' });
    await setDoc(doc(db, 'teams/t2/private/access'), { ownerEmail: 'b@x.com', managers: ['b@x.com'] });
  });
});

// A player's save, the way the app sends it.
function knock(db, path, data, { key = KEY, at = serverTimestamp(), merge = true, team = 't' } = {}) {
  const b = writeBatch(db);
  b.set(doc(db, `teams/${team}/private/knock`), { key, at });
  b.set(doc(db, path), data, { merge });
  return b.commit();
}
const reply = (db, fixture, availability, opts) => knock(db, `teams/${opts?.team ?? 't'}/fixtures/${fixture}`, { availability }, opts);

test('anyone can open a team page; nobody can list teams or read private notes', async () => {
  const db = anyone();
  await assertSucceeds(getDoc(doc(db, 'teams/t')));
  await assertSucceeds(getDocs(collection(db, 'teams/t/players')));
  await assertSucceeds(getDocs(collection(db, 'teams/t/fixtures')));
  await assertFails(getDocs(collection(db, 'teams')));
  for (const d of ['access', 'ratings', 'link', 'knock']) {
    await assertFails(getDoc(doc(db, `teams/t/private/${d}`)));
    await assertFails(getDoc(doc(stranger(), `teams/t/private/${d}`)));
  }
});

test('managers run their own team, including league and weekly settings, and no one else’s', async () => {
  const db = owner();
  const team = { name: 'Rootz', format: 7, formation: '2-3-1', bench: 5, ownerUid: 'u1' };
  await assertSucceeds(setDoc(doc(db, 'teams/t'), { ...team, league: { team: '512', name: 'GREAT AGE FC' } }));
  await assertSucceeds(setDoc(doc(db, 'teams/t'), { ...team, weekly: { day: 0, time: '10:00', venue: 'TP' }, noLeague: true }));
  await assertFails(setDoc(doc(db, 'teams/t'), { ...team, league: { team: 'x'.repeat(5000), name: 'A' } }));
  await assertFails(setDoc(doc(db, 'teams/t'), { ...team, weekly: { day: 9, time: '10:00', venue: '' } }));
  await assertFails(setDoc(doc(db, 'teams/t'), { ...team, ownerUid: 'u9' }));
  await assertSucceeds(getDoc(doc(db, 'teams/t/private/link')));
  await assertSucceeds(setDoc(doc(db, 'teams/t/private/link'), { key: 'n'.repeat(24), created: 'y' }));
  await assertFails(setDoc(doc(db, 'teams/t/private/link'), { key: 'short' }));
  await assertSucceeds(setDoc(doc(db, `teams/t/fixtures/${MATCH}`), { lineup: {}, availability: { p1: 'in' } }, { merge: true }));
  await assertFails(setDoc(doc(db, 'teams/t2/fixtures/f'), { opponent: 'X' }));
  await assertFails(getDoc(doc(db, 'teams/t2/private/access')));
  await assertFails(setDoc(doc(stranger(), 'teams/t/private/link'), { key: 'n'.repeat(24) }));
});

test('creating a team still works exactly as before', async () => {
  const db = as('u5', 'New@x.com');
  await assertSucceeds(setDoc(doc(db, 'teams/new'), { name: 'New', format: 5, formation: '1-2-1', bench: 3, ownerUid: 'u5', created: 'x' }));
  await assertSucceeds(setDoc(doc(db, 'teams/new/private/access'), { ownerEmail: 'new@x.com', managers: ['new@x.com'] }));
  await assertSucceeds(setDoc(doc(db, 'users/u5'), { teams: { new: { name: 'New' } } }, { merge: true }));
  await assertFails(setDoc(doc(anyone(), 'teams/new2'), { name: 'New', format: 5, formation: '1-2-1', bench: 3, ownerUid: 'u5' }));
});

test('with the players’ link: reply to a saved match, or be first to reply to an automatic one', async () => {
  const db = anyone();
  await assertSucceeds(reply(db, 'f1', { p1: 'maybe' }));
  await assertSucceeds(reply(db, 'f1', { p3: 'in' }));
  await assertSucceeds(reply(db, MATCH, { p1: 'in' }));
  await assertSucceeds(reply(db, MATCH, { p2: 'out' }));
  await assertSucceeds(reply(db, 'wk-2027-01-10', { p1: 'in' }));
});

test('without the right key, nothing gets through', async () => {
  const db = anyone();
  await assertFails(updateDoc(doc(db, 'teams/t/fixtures/f1'), { 'availability.p1': 'out' }));
  await assertFails(reply(db, 'f1', { p1: 'out' }, { key: 'wrong'.repeat(5) }));
  await assertFails(reply(db, 'f1', { p1: 'out' }, { at: Timestamp.now() }));
  await assertFails(setDoc(doc(db, 'teams/t/private/knock'), { key: 'wrong'.repeat(5), at: serverTimestamp() }));
  await assertFails(reply(stranger(), 'f1', { p1: 'out' }, { key: '' }));
});

test('an earlier player’s knock can’t be ridden by someone without the key', async () => {
  const db = anyone();
  await assertSucceeds(reply(db, 'f1', { p1: 'maybe' }));
  await assertFails(updateDoc(doc(db, 'teams/t/fixtures/f1'), { 'availability.p1': 'out' }));
  await assertFails(setDoc(doc(db, 'teams/t/players/new'), { name: 'A', pos: 'GK', added: 'x' }));
});

test('one team’s link is no use on another team, or after the manager replaces it', async () => {
  const db = anyone();
  await assertFails(reply(db, MATCH, { p1: 'in' }, { team: 't2' }));
  await assertSucceeds(setDoc(doc(owner(), 'teams/t/private/link'), { key: 'n'.repeat(24), created: 'y' }));
  await assertFails(reply(db, 'f1', { p1: 'out' }));
  await assertSucceeds(reply(db, 'f1', { p1: 'out' }, { key: 'n'.repeat(24) }));
  await assertSucceeds(deleteDoc(doc(owner(), 'teams/t/private/link')));
  await assertFails(reply(db, 'f1', { p1: 'in' }, { key: 'n'.repeat(24) }));
});

test('the players’ link changes one reply and nothing else on a match', async () => {
  const db = anyone();
  const to = (data, opts) => knock(db, 'teams/t/fixtures/f1', data, opts);
  await assertFails(to({ availability: { p1: 'out', p2: 'in' } }));
  await assertFails(to({ availability: { p1: 'star player' } }));
  await assertFails(to({ availability: { p1: deleteField() } }));
  await assertFails(to({ availability: {} }, { merge: false }));
  await assertFails(to({ availability: { p1: 'out' }, opponent: 'Nobody' }));
  await assertFails(to({ result: { gf: 99, ga: 0 } }));
  await assertFails(to({ lineup: { slots: [] } }));
  await assertFails(reply(db, 'made-up', { p1: 'in' }));
  await assertFails(knock(db, `teams/t/fixtures/${MATCH}`, { availability: { p1: 'in' }, opponent: 'X' }));
  const b = writeBatch(db);
  b.set(doc(db, 'teams/t/private/knock'), { key: KEY, at: serverTimestamp() });
  b.delete(doc(db, 'teams/t/fixtures/f1'));
  await assertFails(b.commit());
});

test('the players’ link adds one plain player and ticks "every week", and can’t edit or remove anyone', async () => {
  const db = anyone();
  const player = (id, data, opts) => knock(db, `teams/t/players/${id}`, data, opts);
  await assertSucceeds(player('new', { name: 'New Lad', pos: 'DEF', added: '2026-12-22T10:00:00.000Z' }));
  await assertSucceeds(player('new', { regular: '2026-12-22' }));
  await assertSucceeds(player('p1', { regular: '2026-12-22' }));
  await assertSucceeds(player('p1', { regular: '' }));
  await assertFails(player('p1', { regular: 'whenever' }));
  await assertFails(player('p1', { name: 'Clown' }));
  await assertFails(player('n2', { name: '', pos: 'DEF', added: 'x' }));
  await assertFails(player('n2', { name: 'x'.repeat(41), pos: 'DEF', added: 'x' }));
  await assertFails(player('n2', { name: 'A', pos: 'BOSS', added: 'x' }));
  await assertFails(player('n2', { name: 'A', pos: 'GK', added: 'x', rating: 5 }));
  const b = writeBatch(db);
  b.set(doc(db, 'teams/t/private/knock'), { key: KEY, at: serverTimestamp() });
  b.delete(doc(db, 'teams/t/players/p1'));
  await assertFails(b.commit());
});

test('the players’ link opens nothing private and nothing about the team itself', async () => {
  const db = anyone();
  await assertFails(knock(db, 'teams/t', { name: 'Hacked' }));
  await assertFails(knock(db, 'teams/t/private/ratings', { ratings: { p1: 1 } }));
  await assertFails(knock(db, 'teams/t/private/access', { managers: ['nosy@x.com'] }));
  await assertFails(knock(db, 'teams/t/private/link', { key: 'z'.repeat(24) }));
  await assertFails(getDoc(doc(db, 'teams/t/private/knock')));
});
