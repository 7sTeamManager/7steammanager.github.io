import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authDomainFor, FIREBASE_CONFIG, SELF_HOSTED_AUTH } from '../site/firebase-config.js';

test('a site listed as self-hosting the sign-in helper signs in through its own domain', () => {
  assert.equal(authDomainFor('7steammanager.github.io', ['7steammanager.github.io']), '7steammanager.github.io');
});

test('anywhere else keeps the firebaseapp.com sign-in domain', () => {
  assert.equal(authDomainFor('agzzgaara.github.io', ['7steammanager.github.io']), FIREBASE_CONFIG.authDomain);
});

test('the live site uses the firebaseapp.com sign-in until Google really accepts its own address', () => {
  assert.deepEqual(SELF_HOSTED_AUTH, []);
  assert.equal(authDomainFor('7steammanager.github.io'), 'fir-team-manager.firebaseapp.com');
});
