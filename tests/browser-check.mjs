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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((req, res) => {
  const file = path.join(root, 'site', path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\.])+/, ''));
  try {
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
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
