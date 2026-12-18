// End-to-end check of the page in headless Chrome.
// Run: npm run test:browser   (exits non-zero on any failed check)
// Needs Playwright's Chromium (npx playwright install chromium), or set CHROME_PATH to a Chrome binary.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shots = path.join(root, 'test-results', 'screenshots');
mkdirSync(shots, { recursive: true });

// Tiny static server for site/ (ES modules don't load from file://).
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const file = path.join(root, 'site', path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\.])+/, ''));
  let body;
  try { body = readFileSync(file); } catch {
    try { body = readFileSync(path.join(file, 'index.html')); } catch { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/html' }).end(body);
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/index.html`;

const fakeSrc = readFileSync(path.join(root, 'tests', 'fake-db.js'), 'utf8').replace('export function', 'function');
const isoDay = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failures++; };

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

async function openPage({ width = 1280, height = 900, scheme = 'light', init } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  if (init) await ctx.addInitScript(init);
  // Google Fonts can't be reached from this sandbox; serve empty CSS so the page uses its fallback fonts.
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#app-ready', { state: 'attached', timeout: 5000 });
  return { ctx, page, errors };
}

const SQUAD = [
  ['Kwame Mensah', 'GK', 4], ['Danny Okafor', 'DEF', 4], ['Luis Ferreira', 'DEF', 3], ['Tariq Hussain', 'MID', 5],
  ['Jordan Blake', 'MID', 4], ['Reece Campbell', 'MID', 3], ['Kai Thompson', 'FWD', 5], ['<b>Ollie</b> & Co', 'DEF', 2],
];

async function addPlayer(page, [name, pos, rating]) {
  await page.fill('#pl-name', name);
  await page.selectOption('#pl-pos', pos);
  await page.selectOption('#pl-rating', String(rating));
  await page.click('#pl-save');
}

// ---------- Local mode: the whole flow ----------
{
  const { ctx, page, errors } = await openPage();
  check((await page.textContent('#team-name')).trim() === 'Your 7s side', 'default team name shows');
  check(/this browser/.test(await page.textContent('#note')), 'local-mode note shows');

  await page.click('a[href="#squad"]');
  check(await page.isVisible('#view-squad') && !(await page.isVisible('#view-match')), 'squad tab switches view');
  for (const p of SQUAD) await addPlayer(page, p);
  check((await page.locator('#squad-table tbody tr').count()) === 8, '8 players listed after adding');
  await addPlayer(page, ['kai thompson', 'FWD', 3]);
  check(/already in the squad/.test(await page.textContent('#pl-error')), 'duplicate name refused');
  check((await page.locator('#squad-table b', { hasText: /^Ollie$/ }).count()) === 0 && (await page.textContent('#squad-table')).includes('<b>Ollie</b> & Co'), 'markup in a name shows as text');

  await page.click('a[href="#match"]');
  check(await page.isVisible('#fixture-form'), 'match form shows when nothing is coming up');
  await page.fill('#fx-opponent', 'Northside Athletic');
  await page.fill('#fx-date', isoDay(2));
  await page.fill('#fx-time', '10:00');
  await page.click('#fx-save');
  check((await page.textContent('#fixture-card')).includes('Northside Athletic'), 'next match shows on the card');

  const names = SQUAD.slice(0, 7).map((p) => p[0]);
  for (const n of names) await page.click(`#avail-list button.avail:has-text("${n}")`);
  check(/7 in/.test(await page.textContent('#headcount')), 'headcount shows 7 in');
  check((await page.locator('#pitch .slot.empty').count()) === 0, 'pitch has no empty spots with 7 in');
  check((await page.textContent('#pitch')).includes('Kwame'), 'keeper appears on the pitch');
  const kai = '#avail-list button.avail:has-text("Kai Thompson")';
  await page.click(kai); await page.click(kai);
  check(/6 in/.test(await page.textContent('#headcount')) && /1 more/.test(await page.textContent('#headcount')), 'tapping cycles to out and says 1 more needed');
  check((await page.locator('#pitch .slot.empty').count()) === 1, 'one open spot on the pitch with 6 in');
  await page.click('#avail-list button.avail:has-text("Ollie")');
  check((await page.locator('#pitch .slot.empty').count()) === 0 && (await page.locator('#pitch .slot.off').count()) === 1, 'spare defender covers up front, flagged');
  await page.screenshot({ path: path.join(shots, 'match-1280-light.png'), fullPage: true });

  await page.click('#fx-result');
  check(await page.isVisible('#result-form'), 'score form opens');
  await page.fill('#rs-gf', '3');
  await page.fill('#rs-ga', '1');
  await page.locator('#result-form input.rs-goals').first().fill('5');
  await page.click('#rs-save');
  check(/more goals/i.test(await page.textContent('#rs-error')), 'too many scorer goals refused');
  await page.locator('#result-form input.rs-goals').first().fill('2');
  await page.click('#rs-save');
  check(/3/.test(await page.textContent('#record-points')), 'record shows 3 points after a win');
  check((await page.textContent('#form')).includes('W'), 'form shows a W');
  check((await page.locator('#scorers .bar').count()) >= 1, 'top scorers list fills');
  check((await page.textContent('#results-list')).includes('Northside Athletic'), 'result listed');
  await page.screenshot({ path: path.join(shots, 'results-1280-light.png'), fullPage: true });

  await page.click('a[href="#teams"]');
  await page.click('#pick-all');
  await page.click('#split');
  const a = await page.locator('#team-a .move').count();
  const b = await page.locator('#team-b .move').count();
  check(a + b === 8 && Math.abs(a - b) <= 1, `split makes even sides (${a} v ${b})`);
  await page.locator('#team-a .move').first().click();
  check((await page.locator('#team-b .move').count()) === b + 1, 'tapping a player moves them across');

  await page.reload();
  await page.waitForSelector('#app-ready', { state: 'attached' });
  await page.click('a[href="#squad"]');
  check((await page.locator('#squad-table tbody tr').count()) === 8, 'squad kept after reload');
  await page.click('a[href="#results"]');
  check((await page.textContent('#results-list')).includes('Northside Athletic'), 'result kept after reload');

  check(errors.length === 0, `no console errors (local)${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ---------- Cloud mode with a fake db ----------
{
  const init = `${fakeSrc}
    const __f = createFakeDb();
    __f.docs.set('players/s1', { name: 'Sample Keeper', pos: 'GK', rating: 3, sample: true, added: '2026-12-01T00:00:00.000Z' });
    __f.docs.set('fixtures/x1', { date: '${isoDay(3)}', time: '10:00', opponent: 'Riverside Rangers', venue: 'Trent Park', availability: {}, result: null, sample: true });
    window.__fake = __f;
    window.claude = { use: async (n) => (n === 'db' ? __f.db : null) };`;
  const { ctx, page, errors } = await openPage({ init });
  await page.waitForFunction(() => document.querySelector('#fixture-card')?.textContent.includes('Riverside Rangers'));
  check(await page.isVisible('#sample-note'), 'sample note shows while sample records exist');
  check(!(await page.textContent('#note')).includes('this browser'), 'no local-mode note when the db answers');
  await page.click('#avail-list button.avail:has-text("Sample Keeper")');
  await page.waitForFunction(() => window.__fake.docs.get('fixtures/x1').availability.s1 === 'in');
  check(true, 'availability tap saved to fixtures/x1 via merge');
  await page.click('a[href="#squad"]');
  await addPlayer(page, ['Mo Sesay', 'MID', 3]);
  const saved = await page.evaluate(() => [...window.__fake.docs.entries()].filter(([k, v]) => k.startsWith('players/') && v.name === 'Mo Sesay').length);
  check(saved === 1, 'new player saved under players/<id>');
  await page.click('#edit-team');
  await page.fill('#team-name-input', 'Rootz Rovers');
  await page.click('#team-save');
  await page.waitForFunction(() => window.__fake.docs.get('settings/team')?.name === 'Rootz Rovers');
  check((await page.textContent('#team-name')).includes('Rootz Rovers'), 'team name saved and shown');
  check(errors.length === 0, `no console errors (cloud)${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ---------- Team pages: a pretend Firebase, shared by every browser, enforcing the rules ----------
{
  // The pretend database lives here in Node so several browsers (owner, visitor, co-manager) share it.
  const docs = new Map();
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = isObj(v) && isObj(a?.[k]) ? merge(a[k], v) : v; return o; };
  const seg = (p) => p.split('/');
  const managerOf = (t, u) => Boolean(u?.email) && (docs.get(`teams/${t}/private/access`)?.managers ?? []).includes(u.email.toLowerCase());
  // Mirrors firestore.rules.
  function canRead(path, u) {
    const p = seg(path);
    if (p[0] === 'users') return u?.uid === p[1];
    if (p[0] !== 'teams') return false;
    if (p[2] === 'private') return managerOf(p[1], u);
    return true;
  }
  function canWrite(path, data, u) {
    const p = seg(path);
    if (!u) return false;
    if (p[0] === 'users') return u.uid === p[1];
    if (p[0] !== 'teams') return false;
    const t = p[1];
    if (p.length === 2) {
      if (data && 'badge' in data && !(typeof data.badge === 'string' && data.badge.length <= 30000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data.badge))) return false;
      const old = docs.get(path);
      return old ? managerOf(t, u) && data?.ownerUid === old.ownerUid : data?.ownerUid === u.uid;
    }
    if (p[2] === 'private' && p[3] === 'access') {
      const old = docs.get(path);
      if (!old) return docs.get(`teams/${t}`)?.ownerUid === u.uid && data?.managers?.includes(u.email.toLowerCase());
      return managerOf(t, u) && data?.ownerEmail === old.ownerEmail && data?.managers?.includes(old.ownerEmail);
    }
    return managerOf(t, u);
  }
  const shared = {
    read(kind, path, u) {
      if (!canRead(path, u)) return { error: 'permission-denied' };
      if (kind === 'doc') return { exists: docs.has(path), data: docs.get(path) ?? null };
      const n = seg(path).length + 1;
      return { docs: [...docs.keys()].filter((k) => k.startsWith(path + '/') && seg(k).length === n).sort().map((k) => ({ id: seg(k).pop(), data: docs.get(k) })) };
    },
    write(op, path, data, isMerge, u) {
      const next = op === 'delete' ? null : isMerge && docs.has(path) ? merge(docs.get(path), data) : data;
      if (!canWrite(path, next, u)) return { error: 'permission-denied' };
      if (op === 'delete') docs.delete(path); else docs.set(path, next);
      return { ok: true };
    },
  };
  const FAKE_SDK = {
    app: 'export const initializeApp = (config) => ({ options: config });',
    auth: `const KEY = '__fbUser'; const ls = new Set();
      const cur = () => JSON.parse(sessionStorage.getItem(KEY) || 'null');
      export const getAuth = () => ({});
      export class GoogleAuthProvider {}
      export function onAuthStateChanged(a, cb) { ls.add(cb); queueMicrotask(() => cb(cur())); return () => ls.delete(cb); }
      export async function signInWithPopup() { const u = globalThis.__nextUser; sessionStorage.setItem(KEY, JSON.stringify(u)); ls.forEach((cb) => cb(u)); return { user: u }; }
      export async function signOut() { sessionStorage.removeItem(KEY); ls.forEach((cb) => cb(null)); }`,
    firestore: `const user = () => JSON.parse(sessionStorage.getItem('__fbUser') || 'null');
      const fail = (code) => Object.assign(new Error(code), { code });
      const meta = { fromCache: false, hasPendingWrites: false };
      export const getFirestore = () => ({});
      export const doc = (fs, path) => ({ kind: 'doc', path });
      export const collection = (fs, path) => ({ kind: 'col', path });
      export async function setDoc(ref, data, opts) { const r = await globalThis.__fsWrite('set', ref.path, JSON.parse(JSON.stringify(data)), Boolean(opts?.merge), user()); if (r.error) throw fail(r.error); }
      export async function deleteDoc(ref) { const r = await globalThis.__fsWrite('delete', ref.path, null, false, user()); if (r.error) throw fail(r.error); }
      export function onSnapshot(ref, next, error) {
        let last = null; let stop = false;
        const tick = async () => {
          if (stop) return;
          const r = await globalThis.__fsRead(ref.kind, ref.path, user());
          if (stop) return;
          if (r.error) { stop = true; error?.(fail(r.error)); return; }
          const key = JSON.stringify(r);
          if (key !== last) {
            last = key;
            if (ref.kind === 'doc') next({ id: ref.path.split('/').pop(), exists: () => r.exists, data: () => r.data ?? undefined, metadata: meta });
            else { const d = r.docs.map((x) => ({ id: x.id, exists: () => true, data: () => x.data, metadata: meta })); next({ docs: d, size: d.length, empty: !d.length, metadata: meta }); }
          }
          setTimeout(tick, 120);
        };
        tick();
        return () => { stop = true; };
      }`,
  };
  const people = {
    owner: { uid: 'u-owner', email: 'Owner@x.com', displayName: 'Owner' },
    co: { uid: 'u-co', email: 'co@x.com', displayName: 'Co' },
    other: { uid: 'u-other', email: 'other@x.com', displayName: 'Other' },
  };
  async function openAs(who, url, viewport = { width: 1280, height: 900 }) {
    const ctx = await browser.newContext({ viewport });
    await ctx.addInitScript(`globalThis.__nextUser = ${JSON.stringify(people[who] ?? null)};`);
    await ctx.exposeFunction('__fsRead', (kind, path, u) => shared.read(kind, path, u));
    await ctx.exposeFunction('__fsWrite', (op, path, data, isMerge, u) => shared.write(op, path, data, isMerge, u));
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await ctx.route(/firebasejs\/[^/]+\/firebase-(app|auth|firestore)\.js/, (r) => r.fulfill({
      status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
      body: FAKE_SDK[r.request().url().match(/firebase-(app|auth|firestore)\.js/)[1]],
    }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url);
    await page.waitForSelector('#app-ready', { state: 'attached', timeout: 8000 });
    return { ctx, page, errors };
  }
  const allErrors = [];

  // Owner: sign in on the home page, create an 11-a-side team.
  const o = await openAs('owner', `${URL}?backend=firebase`);
  check(await o.page.isVisible('#home-signin') && !(await o.page.isVisible('nav')), 'teams: home page asks to sign in, no team tabs');
  await o.page.click('#home-signin');
  await o.page.waitForSelector('#create-form', { state: 'visible' });
  await o.page.click('#create-team');
  check(/team name/i.test(await o.page.textContent('#create-error')), 'teams: a blank team name is refused');
  await o.page.fill('#new-team-name', 'Rootz FC');
  await o.page.selectOption('#new-team-format', '11');
  await o.page.click('#create-team');
  await o.page.waitForURL(/team=/);
  const teamUrl = o.page.url();
  const tid = new globalThis.URL(teamUrl).searchParams.get('team');
  await o.page.waitForSelector('#app-ready', { state: 'attached' });
  await o.page.waitForFunction(() => document.getElementById('team-name').textContent === 'Rootz FC');
  check((await o.page.textContent('#team-sub')).includes('11-a-side · 4-4-2'), 'teams: new team shows 11-a-side 4-4-2');
  check((await o.page.locator('#pitch .slot').count()) === 11, 'teams: 11-a-side pitch has 11 spots');
  check((await o.page.textContent('#crest')).trim() === 'RF', 'teams: a team with no badge shows its initials');
  await o.page.waitForFunction(() => !document.body.classList.contains('ro'));
  check(true, 'teams: the creator can edit');

  await o.page.click('a[href="#squad"]');
  for (const p of [['Kwame Mensah', 'GK', 4], ['Danny Okafor', 'DEF', 5], ['Tariq Hussain', 'MID', 5]]) await addPlayer(o.page, p);
  await o.page.waitForFunction(() => document.querySelectorAll('#squad-table tbody tr').length === 3);
  const pubPlayers = [...docs.entries()].filter(([k]) => k.startsWith(`teams/${tid}/players/`)).map(([, v]) => v);
  check(pubPlayers.length === 3 && pubPlayers.every((v) => v.rating === undefined), 'teams: player list saved without ratings');
  check(Object.values(docs.get(`teams/${tid}/private/ratings`)?.ratings ?? {}).sort().join() === '4,5,5', 'teams: ratings saved privately');

  await o.page.fill('#mgr-email', 'not-an-email');
  await o.page.click('#mgr-add');
  check(/valid email/.test(await o.page.textContent('#mgr-error')), 'teams: a bad manager email is refused');
  await o.page.fill('#mgr-email', 'CO@x.com');
  await o.page.click('#mgr-add');
  await o.page.waitForFunction(() => document.getElementById('managers-list').textContent.includes('co@x.com'));
  check(docs.get(`teams/${tid}/private/access`).managers.includes('co@x.com'), 'teams: co-manager added');

  await o.page.click('#edit-team');
  await o.page.selectOption('#team-formation', '3-5-2');
  check((await o.page.inputValue('#team-bench')) === '7', 'teams: 11-a-side bench starts at 7');
  await o.page.selectOption('#team-bench', '9');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await o.page.setInputFiles('#team-badge-file', { name: 'badge.png', mimeType: 'image/png', buffer: png });
  await o.page.click('#team-save');
  await o.page.waitForSelector('#crest img', { timeout: 5000 });
  const badge = docs.get(`teams/${tid}`).badge ?? '';
  check(/^data:image\/(webp|jpeg);base64,/.test(badge) && badge.length <= 30000, `teams: badge shrunk and saved (${badge.length} chars)`);
  await o.page.waitForFunction(() => document.getElementById('team-sub').textContent.includes('3-5-2'));
  check(docs.get(`teams/${tid}`).bench === 9 && docs.get(`teams/${tid}`).ownerUid === 'u-owner', 'teams: formation and bench saved, owner kept');

  await o.page.click('a[href="#match"]');
  await o.page.fill('#fx-opponent', 'Northside Athletic');
  await o.page.fill('#fx-date', isoDay(2));
  await o.page.click('#fx-save');
  await o.page.waitForFunction(() => document.getElementById('fixture-card').textContent.includes('Northside'));
  for (const n of ['Kwame', 'Danny', 'Tariq']) await o.page.click(`#avail-list button.avail:has-text("${n}")`);
  await o.page.waitForFunction(() => /3 in/.test(document.getElementById('headcount').textContent));
  check(/8 more needed for a full eleven/.test(await o.page.textContent('#headcount')), 'teams: headcount counts to eleven');
  const fxDoc = [...docs.entries()].find(([k]) => k.startsWith(`teams/${tid}/fixtures/`))?.[1];
  check(fxDoc?.lineup?.slots?.length === 11 && fxDoc.lineup.slots.some((x) => x.id), 'teams: lineup saved with the availability');
  await o.page.click('#share-btn');
  check((await o.page.inputValue('#share-link')).includes(`team=${tid}`), 'teams: share link shows the team link');
  await o.page.screenshot({ path: path.join(shots, 'team-owner-1280.png'), fullPage: true });
  allErrors.push(...o.errors);
  await o.ctx.close();

  // Visitor: no account, opens the link.
  const v = await openAs('nobody', teamUrl, { width: 390, height: 844 });
  await v.page.waitForFunction(() => document.getElementById('fixture-card').textContent.includes('Northside'));
  check(/View only/.test(await v.page.textContent('#note')), 'teams: visitors see view-only');
  check(await v.page.isVisible('#crest img'), 'teams: visitors see the badge');
  const sawLineup = await v.page.waitForFunction(() => document.getElementById('pitch').textContent.includes('Kwame'), null, { timeout: 4000 }).then(() => true, () => false);
  check(sawLineup, 'teams: visitors see the saved lineup');
  await v.page.click('a[href="#squad"]');
  check(!(await v.page.isVisible('#player-form')) && !(await v.page.isVisible('#managers-box')) && !(await v.page.locator('#squad-table .dots').first().isVisible()), 'teams: visitors see no forms, ratings or managers');
  await v.page.screenshot({ path: path.join(shots, 'team-visitor-390.png'), fullPage: true });
  await v.page.goto(`${URL}?backend=firebase&app=1`);
  await v.page.waitForURL(/team=/, { timeout: 5000 }).catch(() => {});
  check(v.page.url().includes(`team=${tid}`), 'app: opening the installed app goes straight to the last team viewed');
  allErrors.push(...v.errors);
  await v.ctx.close();

  // Co-manager: signs in from the link, can edit, team lands in their list.
  const c = await openAs('co', teamUrl);
  await c.page.click('#coach-btn');
  await c.page.waitForFunction(() => !document.body.classList.contains('ro'));
  check(true, 'teams: co-manager can edit after signing in');
  await c.page.waitForFunction((t) => Boolean(window.__fsRead), tid);
  for (let i = 0; i < 20 && !docs.get('users/u-co')?.teams?.[tid]; i++) await new Promise((r) => setTimeout(r, 100));
  check(docs.get('users/u-co')?.teams?.[tid]?.name === 'Rootz FC', 'teams: team added to co-manager\'s My teams');
  allErrors.push(...c.errors);
  await c.ctx.close();

  // Someone else signed in: still view-only, private docs refused.
  const x = await openAs('other', teamUrl);
  await x.page.click('#coach-btn');
  await x.page.waitForFunction(() => document.getElementById('coach-btn').textContent === 'Sign out');
  await new Promise((r) => setTimeout(r, 400));
  check(await x.page.evaluate(() => document.body.classList.contains('ro')), 'teams: a signed-in non-manager stays view-only');
  allErrors.push(...x.errors);
  await x.ctx.close();

  // A link to a team that doesn't exist.
  const m = await openAs('nobody', `${URL}?backend=firebase&team=nope123`);
  await m.page.waitForFunction(() => document.getElementById('team-name').textContent === 'Team not found');
  check(await m.page.isVisible('#view-missing') && !(await m.page.isVisible('nav')), 'teams: a missing team says so');
  allErrors.push(...m.errors);
  await m.ctx.close();

  // Owner's home page lists the team.
  const h = await openAs('owner', `${URL}?backend=firebase`);
  await h.page.click('#home-signin');
  await h.page.waitForFunction(() => document.getElementById('my-teams').textContent.includes('Rootz FC'));
  check(true, 'teams: My teams lists the new team');
  check(await h.page.isVisible('#my-teams .crest img'), 'teams: My teams shows the badge');
  await h.page.screenshot({ path: path.join(shots, 'home-1280.png'), fullPage: true });
  allErrors.push(...h.errors);
  await h.ctx.close();

  check(allErrors.length === 0, `no console errors (team pages)${allErrors.length ? ': ' + allErrors.join(' | ') : ''}`);
}

// ---------- Installable app: manifest, icons, offline start ----------
{
  const ctx = await browser.newContext();
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForSelector('#app-ready', { state: 'attached' });
  const href = await page.getAttribute('link[rel="manifest"]', 'href');
  const m = href ? await page.evaluate(async (h) => (await fetch(h)).json(), href) : {};
  check(m.name === '7s team manager' && m.display === 'standalone' && m.start_url === './?app=1', 'app: manifest has name, standalone display and start page');
  const sizes = (m.icons ?? []).map((i) => i.sizes);
  check(sizes.includes('192x192') && sizes.includes('512x512') && (m.icons ?? []).some((i) => /maskable/.test(i.purpose ?? '')), 'app: manifest lists 192, 512 and maskable icons');
  const iconsOk = await page.evaluate(async (list) => (await Promise.all(list.map((i) => fetch(i.src)))).every((r) => r.ok && r.headers.get('content-type') === 'image/png'), m.icons ?? []);
  check(iconsOk, 'app: every icon loads');
  check(Boolean(await page.getAttribute('link[rel="apple-touch-icon"]', 'href')) && Boolean(await page.getAttribute('meta[name="theme-color"]', 'content')), 'app: iPhone icon and theme colour set');
  await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  await ctx.setOffline(true);
  const offlineOk = await page.reload().then(() => page.waitForSelector('#app-ready', { state: 'attached', timeout: 5000 })).then(() => true, () => false);
  check(offlineOk, 'app: opens with no connection after the first visit');
  await ctx.setOffline(false);
  await ctx.close();
}

// ---------- Looks: phone and dark ----------
for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [1280, 'dark']]) {
  const init = `${fakeSrc}
    const __f = createFakeDb();
    const sq = ${JSON.stringify(SQUAD.slice(0, 7))};
    sq.forEach(([name, pos, rating], i) => __f.docs.set('players/p' + i, { name, pos, rating, added: '2026-12-01' }));
    __f.docs.set('fixtures/x1', { date: '${isoDay(2)}', time: '10:00', opponent: 'Northside Athletic', venue: 'Trent Park', availability: { p0: 'in', p1: 'in', p2: 'in', p3: 'in', p4: 'maybe', p5: 'in', p6: 'out' }, result: null });
    __f.docs.set('fixtures/x0', { date: '${isoDay(-5)}', time: '10:00', opponent: 'Hilltop United', venue: 'Trent Park', availability: { p0: 'in', p3: 'in', p6: 'in' }, result: { gf: 4, ga: 2, scorers: { p6: 3, p3: 1 }, assists: { p3: 2 } } });
    window.__fake = __f;
    window.claude = { use: async (n) => (n === 'db' ? __f.db : null) };`;
  const { ctx, page, errors } = await openPage({ width, height: width < 500 ? 844 : 900, scheme, init });
  await page.waitForFunction(() => document.querySelector('#fixture-card')?.textContent.includes('Northside'));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, `no sideways scroll at ${width}px ${scheme} (overflow ${overflow})`);
  await page.screenshot({ path: path.join(shots, `match-${width}-${scheme}.png`), fullPage: width < 500 });
  await page.click('a[href="#results"]');
  await page.screenshot({ path: path.join(shots, `results-${width}-${scheme}.png`), fullPage: true });
  await page.click('a[href="#squad"]');
  await page.screenshot({ path: path.join(shots, `squad-${width}-${scheme}.png`), fullPage: true });
  await page.click('a[href="#teams"]');
  await page.click('#pick-all');
  await page.click('#split');
  await page.screenshot({ path: path.join(shots, `teams-${width}-${scheme}.png`), fullPage: true });
  check(errors.length === 0, `no console errors (${width} ${scheme})`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall browser checks passed');
process.exit(failures ? 1 : 0);
