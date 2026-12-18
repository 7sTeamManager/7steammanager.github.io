import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authDomainFor, FIREBASE_CONFIG } from '../site/firebase-config.js';

test('the live site signs in through its own domain (Safari/iPhone safe)', () => {
  assert.equal(authDomainFor('7steammanager.github.io'), '7steammanager.github.io');
});

test('anywhere else keeps the firebaseapp.com sign-in domain', () => {
  assert.equal(authDomainFor('agzzgaara.github.io'), FIREBASE_CONFIG.authDomain);
  assert.equal(authDomainFor('127.0.0.1'), 'fir-team-manager.firebaseapp.com');
});
