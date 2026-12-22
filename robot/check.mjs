// The daily check of the live site: is it up, can people sign in, is private
// data still private, is the league data coming in? With --issue it keeps one
// GitHub issue open while something is wrong and closes it once it is fixed.
//
//   node robot/check.mjs [--issue]
//   node robot/check.mjs --sign-in site/sign-in.js    ask Google which sign-in address to publish
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FIREBASE_CONFIG } from '../site/firebase-config.js';

const TITLE = 'The site needs a look';

// Asks Firebase for the Google sign-in page an address would use, and sees whether Google opens or refuses it.
export async function googleAccepts(fetch, config, site) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${config.apiKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerId: 'google.com', continueUri: `${site}/__/auth/handler` }),
  });
  const { authUri } = await res.json();
  if (!authUri) throw new Error(`Firebase did not offer a Google sign-in page (HTTP ${res.status})`);
  const page = await fetch(authUri);
  return !(/oauth\/error/.test(page.url) || /redirect_uri_mismatch/.test(await page.text()));
}

export const signInFile = (own) => `// Written by robot/check.mjs at publish time: does Google accept this site's own sign-in address?\nexport const OWN_SIGN_IN = ${own};\n`;
const readSignIn = async (fetch, site) => /OWN_SIGN_IN = true/.test(await (await fetch(`${site}/sign-in.js?t=${Date.now()}`)).text());

export async function runChecks({ fetch, site, config, leagueProblems = '' }) {
  const results = [];
  const check = async (name, fn) => {
    let detail = '';
    try { detail = (await fn()) ?? ''; } catch (e) { detail = e.message || 'no answer'; }
    results.push({ name, ok: !detail, detail });
  };
  const need = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url.split('?')[0]}`);
    return res;
  };
  const t = Date.now();
  const store = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents/teams/site-check`;

  await check('The page opens', async () => {
    const html = await (await need(`${site}/?t=${t}`)).text();
    return html.includes('<title>7s team manager') ? '' : 'the page is not the app';
  });
  await check('The app’s files load', async () => { await need(`${site}/app.js?t=${t}`); });
  await check('League matches are published', async () => {
    const data = await (await need(`${site}/league.json?t=${t}`)).json();
    return data.divisions?.length ? '' : 'the league file is empty';
  });
  await check('Sign-in files are in place', async () => {
    for (const f of ['__/auth/handler', '__/auth/iframe', '__/firebase/init.json']) await need(`${site}/${f}`);
  });
  await check('Google accepts the sign-in address', async () => {
    const from = await readSignIn(fetch, site) ? site : `https://${config.authDomain}`;
    return await googleAccepts(fetch, config, from) ? '' : `Google refuses it. Add ${from}/__/auth/handler under Authorised redirect URIs on the Web client in Google Cloud`;
  });
  await check('The database answers', async () => {
    const res = await fetch(`${store}?key=${config.apiKey}`);
    return [200, 404].includes(res.status) ? '' : `HTTP ${res.status}: team pages may not load`;
  });
  await check('Private data stays private', async () => {
    const res = await fetch(`${store}/private/access?key=${config.apiKey}`);
    return res.status === 403 ? '' : `HTTP ${res.status}: the database rules are not protecting manager lists`;
  });
  await check('The league’s site can be read', async () => leagueProblems);
  return results;
}

export function issueAction(open, problems, mention) {
  if (!problems.length) return open ? { do: 'close' } : { do: 'nothing' };
  const body = `${mention} the daily check found something:\n\n${problems.map((p) => `- ${p.name}: ${p.detail}`).join('\n')}\n\nThis closes by itself once the check passes. You can also paste it to Claude to fix.`;
  if (!open) return { do: 'open', body };
  return open.body === body ? { do: 'nothing' } : { do: 'update', body };
}

async function updateIssue(problems) {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token, SITE_OWNER: owner = '' } = process.env;
  const api = async (path, method = 'GET', body) => {
    const res = await fetch(`https://api.github.com/repos/${repo}/issues${path}`, {
      method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }, body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub issues: HTTP ${res.status}`);
    return res.json();
  };
  const open = (await api('?state=open&per_page=100')).find((i) => i.title === TITLE && !i.pull_request) ?? null;
  const act = issueAction(open && { number: open.number, body: open.body.replace(/\r/g, '') }, problems, owner ? `@${owner}` : 'Hello,');
  if (act.do === 'open') await api('', 'POST', { title: TITLE, body: act.body });
  if (act.do === 'update') await api(`/${open.number}`, 'PATCH', { body: act.body });
  if (act.do === 'close') {
    await api(`/${open.number}/comments`, 'POST', { body: 'All checks pass again.' });
    await api(`/${open.number}`, 'PATCH', { state: 'closed' });
  }
  console.log(`Issue: ${act.do}`);
}

const SITE = 'https://7steammanager.github.io';

// Writes the sign-in switch for this publish. If Google can't be asked, keeps what is live now.
async function writeSignIn(file) {
  const live = await readSignIn(fetch, SITE).catch(() => false);
  let own = live;
  try { own = await googleAccepts(fetch, FIREBASE_CONFIG, SITE); } catch (e) { console.log(`Kept the sign-in setting: ${e.message}`); }
  writeFileSync(file, signInFile(own));
  console.log(own ? 'Google accepts the site’s own sign-in address.' : 'Google does not accept the site’s own sign-in address yet; using firebaseapp.com.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${own !== live}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes('--sign-in')) {
  await writeSignIn(process.argv[process.argv.indexOf('--sign-in') + 1]);
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await runChecks({
    fetch, site: SITE, config: FIREBASE_CONFIG, leagueProblems: process.env.LEAGUE_PROBLEMS ?? '',
  });
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? `: ${r.detail}` : ''}`);
  const problems = results.filter((r) => !r.ok);
  if (process.argv.includes('--issue')) await updateIssue(problems);
  process.exitCode = problems.length ? 1 : 0;
}
