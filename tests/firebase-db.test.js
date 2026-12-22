import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirebaseDb, toDbError } from '../site/firebase-db.js';

// A stand-in for the parts of the Firestore SDK the adapter calls, recording each call.
function fakeSdk() {
  const calls = [];
  const listeners = [];
  const sdk = {
    doc: (fs, path) => ({ kind: 'doc', path }),
    collection: (fs, path) => ({ kind: 'col', path }),
    setDoc: async (ref, data, opts) => { calls.push(['setDoc', ref.path, data, opts]); },
    deleteDoc: async (ref) => { calls.push(['deleteDoc', ref.path]); },
    onSnapshot: (ref, next, error) => { listeners.push({ ref, next, error }); return () => {}; },
    serverTimestamp: () => 'SERVER_TIME',
    writeBatch: () => { const sets = []; return { set: (ref, data, opts) => sets.push([ref.path, data, opts]), commit: async () => { calls.push(['batch', sets]); } }; },
  };
  return { sdk, calls, listeners };
}
const fsDoc = (id, data) => ({ id, exists: () => data !== undefined, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } });

test('set replaces the whole document', async () => {
  const { sdk, calls } = fakeSdk();
  await createFirebaseDb(sdk, {}).doc('players/p1').set({ name: 'Kai' });
  assert.deepEqual(calls, [['setDoc', 'players/p1', { name: 'Kai' }, undefined]]);
});

test('update merges, so one availability tap never wipes another', async () => {
  const { sdk, calls } = fakeSdk();
  await createFirebaseDb(sdk, {}).doc('fixtures/f1').update({ availability: { p2: 'in' } });
  assert.deepEqual(calls, [['setDoc', 'fixtures/f1', { availability: { p2: 'in' } }, { merge: true }]]);
});

test('a batch saves several documents together, with the server’s clock', async () => {
  const { sdk, calls } = fakeSdk();
  const db = createFirebaseDb(sdk, {});
  await db.batch([{ path: 'a/1', data: { at: db.now() } }, { path: 'b/2', data: { x: 1 }, merge: true }]);
  assert.deepEqual(calls, [['batch', [['a/1', { at: 'SERVER_TIME' }, {}], ['b/2', { x: 1 }, { merge: true }]]]]);
});

test('a refused batch is reported like a refused write', async () => {
  const { sdk } = fakeSdk();
  sdk.writeBatch = () => ({ set() {}, commit: async () => { throw Object.assign(new Error('no'), { code: 'permission-denied' }); } });
  await assert.rejects(createFirebaseDb(sdk, {}).batch([]), (e) => e.code === 'invalid_argument');
});

test('collection().doc(id) and delete address the right document', async () => {
  const { sdk, calls } = fakeSdk();
  await createFirebaseDb(sdk, {}).collection('players').doc('p9').delete();
  assert.deepEqual(calls, [['deleteDoc', 'players/p9']]);
});

test('document snapshots expose exists as a boolean', () => {
  const { sdk, listeners } = fakeSdk();
  let got;
  createFirebaseDb(sdk, {}).doc('settings/team').onSnapshot((s) => { got = s; });
  listeners[0].next(fsDoc('team', { name: 'Rootz' }));
  assert.equal(got.exists, true);
  assert.deepEqual(got.data(), { name: 'Rootz' });
  listeners[0].next(fsDoc('team', undefined));
  assert.equal(got.exists, false);
});

test('collection snapshots keep ids, data and metadata', () => {
  const { sdk, listeners } = fakeSdk();
  let got;
  createFirebaseDb(sdk, {}).collection('players').onSnapshot((s) => { got = s; });
  assert.equal(listeners[0].ref.path, 'players');
  listeners[0].next({ docs: [fsDoc('a', { name: 'A' }), fsDoc('b', { name: 'B' })], size: 2, empty: false, metadata: { fromCache: true, hasPendingWrites: false } });
  assert.deepEqual(got.docs.map((d) => [d.id, d.data().name]), [['a', 'A'], ['b', 'B']]);
  assert.equal(got.metadata.fromCache, true);
});

test('a refused write becomes invalid_argument, which turns the page read-only', async () => {
  const { sdk } = fakeSdk();
  sdk.setDoc = async () => { throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }); };
  await assert.rejects(createFirebaseDb(sdk, {}).doc('players/p1').set({}), (e) => e.code === 'invalid_argument');
});

test('listener errors are translated too', () => {
  const { sdk, listeners } = fakeSdk();
  let err;
  createFirebaseDb(sdk, {}).collection('players').onSnapshot(() => {}, (e) => { err = e; });
  listeners[0].error({ code: 'permission-denied', message: 'no' });
  assert.equal(err.code, 'invalid_argument');
});

test('unknown Firebase errors count as temporary', () => {
  assert.equal(toDbError({ code: 'deadline-exceeded' }).code, 'unavailable');
  assert.equal(toDbError({ code: 'resource-exhausted' }).code, 'quota_exceeded');
  assert.equal(toDbError(undefined).code, 'unavailable');
});

import { authErrorMessage } from '../site/firebase-db.js';

test('sign-in errors explain the real cause', () => {
  assert.match(authErrorMessage({ code: 'auth/unauthorized-domain' }), /Authorised domains/);
  assert.match(authErrorMessage({ code: 'auth/operation-not-allowed' }), /Sign-in method/);
  assert.match(authErrorMessage({ code: 'auth/popup-blocked' }), /pop-up/);
  assert.match(authErrorMessage({ code: 'auth/network-request-failed' }), /connection/);
  assert.match(authErrorMessage({ code: 'auth/weird-thing' }), /auth\/weird-thing/);
  assert.equal(authErrorMessage({ code: 'auth/popup-closed-by-user' }), '');
  assert.equal(authErrorMessage({ code: 'auth/cancelled-popup-request' }), '');
});
