import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authDomainFor, FIREBASE_CONFIG } from '../site/firebase-config.js';
import { OWN_SIGN_IN } from '../site/sign-in.js';

test('the live site signs in through its own address once Google accepts it (Safari/iPhone safe)', () => {
  assert.equal(authDomainFor('7steammanager.github.io', true), '7steammanager.github.io');
});

test('until then, and anywhere else, sign-in goes through firebaseapp.com', () => {
  assert.equal(authDomainFor('7steammanager.github.io', false), FIREBASE_CONFIG.authDomain);
  assert.equal(authDomainFor('agzzgaara.github.io', true), FIREBASE_CONFIG.authDomain);
  assert.equal(authDomainFor('127.0.0.1', true), 'fir-team-manager.firebaseapp.com');
});

test('the copy in the repo is the safe one; the robot switches it at publish time', () => {
  assert.equal(OWN_SIGN_IN, false);
  assert.equal(authDomainFor('7steammanager.github.io'), 'fir-team-manager.firebaseapp.com');
});
