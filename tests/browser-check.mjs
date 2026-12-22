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
const isoDay = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const weekday = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });

// The robot's league.json, with dates around today so this never goes stale.
const lm = (id, day, h, a, extra = {}) => ({ id: String(id), date: isoDay(day), time: '18:00', pitch: 'Pitch 9', h, a, ...extra });
const LEAGUE = { site: 'football5s.spawtz.com', updated: new Date().toISOString(), divisions: [
  { id: '66-13-105', league: 'Trent Park Sunday 7s with Rootz TV', season: 'Season 7', division: 'Division One', format: 7, live: true, url: 'https://football5s.spawtz.com/Leagues/Standings?DivisionId=105',
    teams: { 512: 'GREAT AGE FC', 751: 'BOVAHOLICS', 785: 'VOID FC', 517: 'THE LAST OTTOMANS' },
    table: [{ t: '512', p: 2, w: 1, d: 1, l: 0, f: 12, a: 11, gd: 1, pts: 4 }, { t: '751', p: 2, w: 1, d: 0, l: 1, f: 9, a: 8, gd: 1, pts: 3 }, { t: '517', p: 2, w: 0, d: 2, l: 0, f: 9, a: 9, gd: 0, pts: 2 }, { t: '785', p: 2, w: 0, d: 0, l: 2, f: 8, a: 10, gd: -2, pts: 0 }],
    matches: [lm(1, -9, '512', '517', { hg: 5, ag: 5 }), lm(2, -2, '785', '512', { hg: 6, ag: 7 }), lm(3, 5, '512', '751'), lm(4, 12, '785', '512', { time: '21:00' }), lm(5, 19, '517', '512', { time: '19:00' })] },
  { id: '66-13-106', league: 'Trent Park Sunday 7s with Rootz TV', season: 'Season 7', division: 'Division Two', format: 7, live: true, url: '', teams: { 474: 'DA OPPS', 700: 'MOB CF' }, table: [], matches: [lm(9, 5, '474', '700')] },
  { id: '60-13-94', league: 'Trent Park NXT LVL 7s', season: 'Season 6', division: 'Div 1', format: 7, live: false, url: '', teams: { 512: 'GREAT AGE FC', 474: 'DA OPPS' }, table: [], matches: [lm(8, -80, '512', '474', { hg: 3, ag: 1 })] },
] };

const server = createServer((req, res) => {
  const name = req.url.split('?')[0];
  if (name === '/league.json') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(LEAGUE)); return; }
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
  // Mirrors firestore.rules (which are themselves tested against Firebase's emulator in tests/rules).
  let oldRules = false; // before the players' link was added to the rules
  function canRead(path, u) {
    const p = seg(path);
    if (p[0] === 'users') return u?.uid === p[1];
    if (p[0] !== 'teams') return false;
    if (oldRules && (p[3] === 'link' || p[3] === 'knock')) return false;
    if (p[3] === 'knock') return false;
    if (p[2] === 'private') return managerOf(p[1], u);
    return true;
  }
  // What the players' link may do: one reply, one new player, or the every-week tick.
  function linkMay(path, next) {
    const [, , kind, id] = seg(path);
    const old = docs.get(path) ?? {};
    const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(old[k]));
    if (kind === 'fixtures') {
      const replies = Object.keys(next.availability ?? {}).filter((k) => next.availability[k] !== old.availability?.[k]);
      return changed.join() === 'availability' && replies.length === 1 && (docs.has(path) || /^(lg|wk)-\d{4}-\d\d-\d\d/.test(id));
    }
    if (kind === 'players') return docs.has(path) ? changed.join() === 'regular' : Object.keys(next).sort().join() === 'added,name,pos';
    return false;
  }
  function canWrite(path, data, u) {
    const p = seg(path);
    if (oldRules && (p[3] === 'link' || p[3] === 'knock')) return false;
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
    batch(writes, u) {
      const knock = writes.find((w) => seg(w.path)[3] === 'knock');
      const team = knock && seg(knock.path)[1];
      const keyOk = !oldRules && knock && knock.data.key === docs.get(`teams/${team}/private/link`)?.key;
      const ready = writes.map((w) => [w, w.merge && docs.has(w.path) ? merge(docs.get(w.path), w.data) : w.data]);
      for (const [w, next] of ready) if (!(w === knock ? keyOk : canWrite(w.path, next, u) || (keyOk && seg(w.path)[1] === team && linkMay(w.path, next)))) return { error: 'permission-denied' };
      for (const [w, next] of ready) docs.set(w.path, next);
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
      export const serverTimestamp = () => ({ now: true });
      export const writeBatch = () => { const list = []; return {
        set: (ref, data, opts) => list.push({ path: ref.path, data: JSON.parse(JSON.stringify(data)), merge: Boolean(opts?.merge) }),
        commit: async () => { const r = await globalThis.__fsBatch(list, user()); if (r.error) throw fail(r.error); },
      }; };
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
  async function openAs(who, url, viewport = { width: 1280, height: 900 }, scheme = 'light') {
    const ctx = await browser.newContext({ viewport, colorScheme: scheme });
    await ctx.addInitScript(`globalThis.__nextUser = ${JSON.stringify(people[who] ?? null)};`);
    await ctx.exposeFunction('__fsRead', (kind, path, u) => shared.read(kind, path, u));
    await ctx.exposeFunction('__fsWrite', (op, path, data, isMerge, u) => shared.write(op, path, data, isMerge, u));
    await ctx.exposeFunction('__fsBatch', (writes, u) => shared.batch(writes, u));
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

  // ---------- Autopilot: league matches, the players' link, messages ----------
  const phone = { width: 390, height: 844 };
  const until = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const shows = (page, sel, re, ms = 6000) => page.waitForFunction(([q, src, flags]) => new RegExp(src, flags).test(document.querySelector(q)?.textContent ?? ''), [sel, re.source, re.flags], { timeout: ms }).then(() => true, () => false);
  const shot = (page, name) => page.screenshot({ path: path.join(shots, `auto-${name}.png`), fullPage: true });

  const g = await openAs('owner', `${URL}?backend=firebase`, phone);
  await g.page.click('#home-signin');
  await g.page.fill('#new-team-name', 'Great Age');
  await g.page.click('#create-team');
  await g.page.waitForURL(/team=/);
  const gUrl = g.page.url();
  const gid = new globalThis.URL(gUrl).searchParams.get('team');
  await g.page.waitForSelector('#setup-card', { state: 'visible' });
  check(await shows(g.page, '#setup-card h3', /Are you GREAT AGE FC\?/) && (await g.page.inputValue('#league-team')) === '512', 'auto: spots the league team with the same name');
  await shot(g.page, 'setup-390');
  await g.page.selectOption('#league-team', '');
  await g.page.click('#league-form button');
  check(/Choose your team/.test(await g.page.textContent('#league-error')), 'auto: asks for a team if none is chosen');
  await g.page.selectOption('#league-team', '512');
  await g.page.click('#league-form button');
  check(await shows(g.page, '#fixture-card', /from the league.*BOVAHOLICS/s), 'auto: one tap fills in the next league match');
  check(docs.get(`teams/${gid}`).league?.team === '512' && ![...docs.keys()].some((k) => k.startsWith(`teams/${gid}/fixtures/`)), 'auto: only the link is saved, not the matches');
  check((await g.page.locator('#fx-edit, #fx-delete, #fx-result').count()) === 0, 'auto: nothing to edit or enter on an upcoming league match');
  await g.page.click('a[href="#results"]');
  check((await g.page.textContent('#record-wdl')).trim() === '1-1-0' && (await g.page.textContent('#record-goals')).trim() === '12–11', 'auto: this season’s results are already in');
  check((await g.page.textContent('#league-table tr.us')).includes('GREAT AGE FC') && (await g.page.locator('#league-table tbody tr').count()) === 4, 'auto: league table shows with our row picked out');
  await g.page.click('#season-switch');
  check((await g.page.textContent('#record-wdl')).trim() === '2-1-0', 'auto: all time adds last season');
  await g.page.click('#season-switch');

  await g.page.click('a[href="#squad"]');
  for (const p of SQUAD.slice(0, 7)) await addPlayer(g.page, p);
  await g.page.waitForFunction(() => document.querySelectorAll('#squad-table tbody tr').length === 7);
  await g.page.click('a[href="#match"]');
  check(await shows(g.page, '#needs', /Who scored your 7 against VOID FC\?/) && await shows(g.page, '#needs', new RegExp(`7 short for ${weekday(isoDay(5))}\\. 7 haven’t replied`)), 'auto: says what still needs a manager');
  await shot(g.page, 'manager-390');
  await g.page.click('#needs button[data-need="scorers"]');
  check(await g.page.isVisible('#result-form') && (await g.page.getAttribute('#rs-gf', 'readonly')) !== null && (await g.page.inputValue('#rs-gf')) === '7', 'auto: the league’s score is filled in and fixed');
  await g.page.locator('#result-form tr:has-text("Kai Thompson") .rs-goals').fill('4');
  await g.page.click('#rs-save');
  check(await until(() => Object.values(docs.get(`teams/${gid}/fixtures/lg-${isoDay(-2)}-2`)?.result?.scorers ?? {}).join() === '4'), 'auto: scorers saved on the league match');

  // The players' link.
  await g.page.click('#share-btn');
  await g.page.waitForSelector('#share-players', { state: 'visible' });
  const playersUrl = await g.page.inputValue('#players-link');
  check(/[?&]in=[a-z0-9]{24}/.test(playersUrl) && !(await g.page.inputValue('#share-link')).includes('in='), 'auto: a players’ link and a separate view-only link');
  await shot(g.page, 'share-390');
  await g.page.click('a[href="#match"]');
  await g.page.click('#fx-message');
  const msg = await g.page.inputValue('#msg-text');
  check(msg.includes('Great Age v BOVAHOLICS') && msg.includes('Who’s in? We need 7.') && msg.includes(playersUrl), 'auto: the group message is written, with the players’ link');
  check((await g.page.getAttribute('#msg-wa', 'href')) === `https://wa.me/?text=${encodeURIComponent(msg)}`, 'auto: WhatsApp opens with the message');
  await shot(g.page, 'message-390');
  await g.page.click('#msg-close');

  // A player on their phone, no account.
  const k = await openAs('nobody', playersUrl, phone);
  check(await shows(k.page, '#me-card', /Who are you\?/) && !(await k.page.isVisible('#note')), 'auto: the players’ link asks who you are');
  await shot(k.page, 'who-390');
  await k.page.click('#me-card button:has-text("Kai Thompson")');
  check(await shows(k.page, '#me-card', /Kai, are you in\?.*BOVAHOLICS.*haven’t replied yet/s), 'auto: then asks about the next match');
  await shot(k.page, 'player-390');
  await k.page.click('#me-card .reply:not(.small) [data-reply="in"]');
  const kai = [...docs.entries()].find(([d, v]) => d.startsWith(`teams/${gid}/players/`) && v.name === 'Kai Thompson')[0].split('/').pop();
  const nextId = `teams/${gid}/fixtures/lg-${isoDay(5)}-3`;
  check(await until(() => docs.get(nextId)?.availability?.[kai] === 'in'), 'auto: a tap on In is saved');
  check(await shows(k.page, '#me-status', /You’re in\./) && await shows(k.page, '#headcount', /1 in/), 'auto: and shown back to the player');
  check(!JSON.stringify([...docs].filter(([d]) => !d.includes('/private/'))).includes(new globalThis.URL(playersUrl).searchParams.get('in')), 'auto: the link’s key is nowhere public');
  await k.page.click('#me-card .later >> nth=0 >> [data-reply="out"]');
  check(await until(() => docs.get(`teams/${gid}/fixtures/lg-${isoDay(12)}-4`)?.availability?.[kai] === 'out'), 'auto: later matches can be answered too');
  await k.page.click('#me-regular');
  check(await until(() => docs.get(`teams/${gid}/players/${kai}`).regular === isoDay(0)), 'auto: "in every week" is saved');
  check(await until(async () => (await k.page.locator('#me-card .later >> nth=1 >> [data-reply="in"][aria-pressed="true"]').count()) === 1), 'auto: every-week players show as in for a match they haven’t touched');
  const cal = await k.page.getAttribute('#me-card a.go', 'href');
  check(/\/cal\/512\.ics$/.test(cal), 'auto: calendar link is for the right team');
  await k.page.goto(gUrl);
  check(await shows(k.page, '#me-card', /Kai, are you in\?/), 'auto: the phone remembers the player, even on the plain link');
  allErrors.push(...k.errors);

  // Someone new adds himself.
  const n = await openAs('nobody', playersUrl, phone);
  await n.page.click('#join-open');
  await n.page.fill('#join-name', 'kwame mensah');
  await n.page.click('#join-form button[type=submit]');
  check(/already in the squad.*tap your name/i.test(await n.page.textContent('#join-error')), 'auto: a name already in the squad points back to the list');
  await n.page.fill('#join-name', 'Femi Ade');
  await n.page.selectOption('#join-pos', 'DEF');
  await n.page.click('#join-form button[type=submit]');
  check(await shows(n.page, '#me-card', /Femi, are you in\?/), 'auto: a new player adds himself and can reply at once');
  allErrors.push(...n.errors);
  await n.ctx.close();

  // Back on the manager's phone, still open: replies are in and the lineup saved itself.
  check(await shows(g.page, '#headcount', /1 in/), 'auto: the manager sees replies come in live');
  check(await until(() => docs.get(nextId)?.lineup?.slots.some((x) => x.id === kai)), 'auto: the lineup saves itself');
  await g.page.click('a[href="#squad"]');
  check(await shows(g.page, '#squad-table', /Femi Ade/) && await shows(g.page, '#squad-table', /In every week/), 'auto: the new player and the every-week tag show in the squad');
  await g.page.click('a[href="#match"]');
  for (const who of ['Kwame', 'Danny', 'Luis', 'Tariq', 'Jordan', 'Reece', 'Femi']) await g.page.click(`#avail-list button.avail:has-text("${who}")`);
  check(await shows(g.page, '#headcount', /8 in.*Full seven plus 1/), 'auto: managers can still tap for people');
  check(await shows(g.page, '#needs', /Nothing needs you/), 'auto: with a full side, nothing needs the manager');
  await until(() => docs.get(nextId)?.lineup?.slots.every((x) => x.id));
  await shot(g.page, 'all-set-390');

  // The same screens in the dark, and on a computer.
  for (const [who, url, view, scheme, name] of [['owner', gUrl, phone, 'dark', 'manager-390-dark'], ['nobody', playersUrl, phone, 'dark', 'player-390-dark'], ['owner', gUrl, { width: 1280, height: 900 }, 'light', 'manager-1280']]) {
    const d = await openAs(who, url, view, scheme);
    if (who === 'owner') { await d.page.click('#coach-btn'); await d.page.waitForSelector('#needs', { state: 'visible' }); } else { await d.page.click('#me-card button:has-text("Kai Thompson")'); await d.page.waitForSelector('#me-regular'); }
    await d.page.click('#coming-title');
    const wide = await d.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(wide <= 0, `auto: no sideways scroll (${name}, overflow ${wide})`);
    await shot(d.page, name);
    allErrors.push(...d.errors);
    await d.ctx.close();
  }

  // Someone drops out; a visitor with only the view-only link sees the lineup put right.
  const before = docs.get(nextId).lineup;
  await g.ctx.setOffline(false);
  await k.page.click('#me-card .reply:not(.small) [data-reply="out"]');
  await until(() => docs.get(nextId)?.availability?.[kai] === 'out');
  docs.set(nextId, { ...docs.get(nextId), lineup: before }); // as if no manager had the page open
  const w = await openAs('nobody', gUrl, phone);
  check(await shows(w.page, '#headcount', /7 in/) && !(await w.page.isVisible('#me-card')) && !(await w.page.isVisible('#needs')) && !(await w.page.isVisible('#setup-card')), 'auto: view-only visitors get no reply buttons or manager cards');
  check(!(await w.page.textContent('#pitch')).includes('Kai') && (await w.page.locator('#pitch .slot.empty').count()) === 0, 'auto: visitors see the lineup without the player who dropped out');
  await w.page.click('a[href="#results"]');
  check(await w.page.isVisible('#league-table'), 'auto: visitors see the table');
  await shot(w.page, 'table-390');
  allErrors.push(...w.errors);
  await w.ctx.close();

  // The manager replaces the link: the old one stops, with a clear message.
  await g.page.click('#new-players-link');
  check(/Sure\?/.test(await g.page.textContent('#new-players-link')), 'auto: replacing the link asks first');
  await g.page.click('#new-players-link');
  check(await until(async () => (await g.page.inputValue('#players-link')) !== playersUrl), 'auto: a new link is made');
  await k.page.click('#me-card .reply:not(.small) [data-reply="in"]');
  check(await shows(k.page, '#note', /replaced or switched off/) && docs.get(nextId).availability[kai] === 'out', 'auto: the old link says so and changes nothing');
  await k.ctx.close();
  allErrors.push(...g.errors);
  await g.ctx.close();

  // A team outside the league: weekly matches, one skipped and put back.
  const y = await openAs('owner', `${URL}?backend=firebase`, phone);
  await y.page.click('#home-signin');
  await y.page.fill('#new-team-name', 'Friday Fives');
  await y.page.selectOption('#new-team-format', '5');
  await y.page.click('#create-team');
  await y.page.waitForURL(/team=/);
  const yid = new globalThis.URL(y.page.url()).searchParams.get('team');
  await y.page.waitForSelector('#weekly-form', { state: 'visible' });
  await y.page.selectOption('#weekly-day', String(new Date(`${isoDay(3)}T12:00:00`).getDay()));
  await y.page.fill('#weekly-time', '20:00');
  await y.page.fill('#weekly-venue', 'Powerleague');
  await y.page.click('#weekly-form button');
  check(await shows(y.page, '#fixture-card', /Opponent to be confirmed.*20:00 · Powerleague/s), 'auto: a weekly slot makes the next match');
  await y.page.click('#fx-skip');
  check(await until(() => docs.get(`teams/${yid}/fixtures/wk-${isoDay(3)}`)?.off === true), 'auto: "no game this week" is saved');
  await y.page.click('#coming-title');
  await y.page.click('#coming-list button[data-back]');
  check(await until(() => docs.get(`teams/${yid}/fixtures/wk-${isoDay(3)}`)?.off === false), 'auto: and can be put back');
  await y.page.click('#edit-team');
  check(/every .* at 20:00/.test(await y.page.textContent('#team-source-text')), 'auto: Team settings says where matches come from');
  await shot(y.page, 'weekly-390');
  check(!(await y.page.textContent('body')).includes('vs Opponent'), 'auto: never says "vs Opponent to be confirmed"');

  // Until the new database rules are published, the players' link stays out of the way.
  oldRules = true;
  await y.page.reload();
  await y.page.waitForFunction(() => !document.body.classList.contains('ro') && document.getElementById('fixture-card').textContent.includes('Powerleague'));
  await y.page.click('#share-btn');
  check(!(await y.page.isVisible('#share-players')) && await y.page.isVisible('#players-soon') && (await y.page.inputValue('#share-link')).includes(yid), 'auto: before the rules are updated, only the view-only link is offered');
  await y.page.click('a[href="#squad"]');
  await addPlayer(y.page, ['Test Player', 'MID', 3]);
  await y.page.waitForFunction(() => document.querySelectorAll('#squad-table .edit').length === 1);
  await y.page.click('a[href="#match"]');
  await y.page.click('#fx-message');
  check(/Reply here\.$/.test(await y.page.inputValue('#msg-text')) && !(await y.page.evaluate(() => document.body.classList.contains('ro'))), 'auto: the group message still works without it');
  oldRules = false;
  allErrors.push(...y.errors);
  await y.ctx.close();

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
