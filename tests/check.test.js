import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks, issueAction, googleAccepts, signInFile } from '../robot/check.mjs';

const SITE = 'https://7steammanager.github.io';
const CONFIG = { apiKey: 'KEY', projectId: 'proj', authDomain: 'proj.firebaseapp.com' };

// A pretend internet: url fragment -> [status, body, final url]
function web(overrides = {}) {
  const pages = {
    [`${SITE}/?`]: [200, '<title>7s team manager</title>'],
    [`${SITE}/app.js`]: [200, 'code'],
    [`${SITE}/sign-in.js`]: [200, 'export const OWN_SIGN_IN = true;'],
    [`${SITE}/league.json`]: [200, '{"divisions":[{"id":"1"}]}'],
    [`${SITE}/__/auth/handler`]: [200, 'x'], [`${SITE}/__/auth/iframe`]: [200, 'x'],
    [`${SITE}/__/firebase/init.json`]: [200, '{}'],
    'identitytoolkit.googleapis.com': [200, '{"authUri":"https://accounts.google.com/o/oauth2/auth?client_id=1"}'],
    'accounts.google.com/o/oauth2/auth': [200, 'Sign in', 'https://accounts.google.com/v3/signin/identifier?x=1'],
    'documents/teams/site-check?': [404, '{"error":{"status":"NOT_FOUND"}}'],
    'documents/teams/site-check/private/access': [403, '{"error":{"status":"PERMISSION_DENIED"}}'],
    ...overrides,
  };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([String(url), init]);
    const key = Object.keys(pages).filter((k) => String(url).includes(k)).sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`no page for ${url}`);
    if (pages[key] === 'down') throw new Error('fetch failed');
    const [status, body, final] = pages[key];
    return { ok: status < 400, status, url: final ?? String(url), text: async () => body, json: async () => JSON.parse(body) };
  };
  return { fetch, calls };
}
const failed = (results) => results.filter((r) => !r.ok);

test('a healthy site passes every check', async () => {
  const { fetch, calls } = web();
  const r = await runChecks({ fetch, site: SITE, config: CONFIG });
  assert.deepEqual(failed(r), []);
  assert.ok(r.length >= 6);
  const auth = calls.find(([u]) => u.includes('createAuthUri'));
  assert.equal(JSON.parse(auth[1].body).continueUri, `${SITE}/__/auth/handler`, 'asks Google about the address the app really uses');
});

test('Google refusing the address the app uses is caught and explained', async () => {
  for (const reply of [
    [200, 'Error', 'https://accounts.google.com/signin/oauth/error?authError=ChVyZWRpcmVjdF91cmlfbWlzbWF0Y2g'],
    [400, 'Error 400: redirect_uri_mismatch'],
  ]) {
    const { fetch } = web({ 'accounts.google.com/o/oauth2/auth': reply });
    const bad = failed(await runChecks({ fetch, site: SITE, config: CONFIG }));
    assert.equal(bad.length, 1);
    assert.match(bad[0].name, /Google/);
    assert.match(bad[0].detail, /7steammanager\.github\.io\/__\/auth\/handler/);
  }
});

test('while the site still uses the firebaseapp.com sign-in, that is the address checked', async () => {
  const { fetch, calls } = web({ [`${SITE}/sign-in.js`]: [200, 'export const OWN_SIGN_IN = false;'] });
  assert.deepEqual(failed(await runChecks({ fetch, site: SITE, config: CONFIG })), []);
  const auth = calls.find(([u]) => u.includes('createAuthUri'));
  assert.equal(JSON.parse(auth[1].body).continueUri, 'https://proj.firebaseapp.com/__/auth/handler');
});

test('the sign-in switch follows Google’s answer, and stays put when Google can’t be asked', async () => {
  const refusal = { 'accounts.google.com/o/oauth2/auth': [200, '', 'https://accounts.google.com/signin/oauth/error?authError=x'] };
  assert.equal(await googleAccepts(web().fetch, CONFIG, SITE), true);
  assert.equal(await googleAccepts(web(refusal).fetch, CONFIG, SITE), false);
  await assert.rejects(googleAccepts(web({ 'identitytoolkit.googleapis.com': [500, '{}'] }).fetch, CONFIG, SITE));
  assert.match(signInFile(true), /export const OWN_SIGN_IN = true;/);
  assert.match(signInFile(false), /export const OWN_SIGN_IN = false;/);
});

test('missing sign-in files, a missing page and an outage are each reported once', async () => {
  const missing = failed(await runChecks({ ...web({ [`${SITE}/__/auth/handler`]: [404, ''] }), site: SITE, config: CONFIG }));
  assert.deepEqual(missing.map((m) => m.name), ['Sign-in files are in place']);
  const down = failed(await runChecks({ ...web({ [`${SITE}/?`]: 'down' }), site: SITE, config: CONFIG }));
  assert.match(down[0].detail, /fetch failed/);
});

test('private data that anyone can read is an alarm', async () => {
  const { fetch } = web({ 'documents/teams/site-check/private/access': [404, '{}'] });
  const bad = failed(await runChecks({ fetch, site: SITE, config: CONFIG }));
  assert.deepEqual(bad.map((b) => b.name), ['Private data stays private']);
});

test('league trouble from the robot is passed on', async () => {
  const bad = failed(await runChecks({ ...web(), site: SITE, config: CONFIG, leagueProblems: 'Division One: HTTP 503' }));
  assert.deepEqual(bad.map((b) => b.detail), ['Division One: HTTP 503']);
});

test('one issue at a time: open it, keep it up to date, close it when fixed', () => {
  const bad = [{ name: 'The page opens', ok: false, detail: 'HTTP 500' }];
  const opened = issueAction(null, bad, '@owner');
  assert.equal(opened.do, 'open');
  assert.match(opened.body, /@owner/);
  assert.match(opened.body, /The page opens: HTTP 500/);
  assert.equal(issueAction({ number: 4, body: opened.body }, bad, '@owner').do, 'nothing', 'the same problem does not nag every day');
  assert.equal(issueAction({ number: 4, body: 'something else' }, bad, '@owner').do, 'update');
  assert.equal(issueAction({ number: 4, body: opened.body }, [], '@owner').do, 'close');
  assert.equal(issueAction(null, [], '@owner').do, 'nothing');
});
