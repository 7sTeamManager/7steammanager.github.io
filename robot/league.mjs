// The league robot. Reads the league's public pages and writes site/league.json
// plus one calendar per team, so the app can fill in matches, scores and the
// table by itself.
//
//   node robot/league.mjs --out site --live https://7steammanager.github.io [--quick]
//
// --live   where the published copy is: the last good data, kept if a page can't be read
// --quick  match evenings: only ask about divisions still waiting for a score today
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseLeagueList, parseMatches, parseTable, londonToUtc } from './spawtz.mjs';

const LIST = 'https://football5s.spawtz.com/ActionController/LeagueList';
const AGENT = '7s-team-manager (+https://7steammanager.github.io)';
const MATCH_MINUTES = 60;
const KEEP_DIVISIONS = 12;

const kickoff = (m) => londonToUtc(m.date, m.time);
const byTime = (a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.id.localeCompare(b.id);
const finished = (m, now) => now - kickoff(m) >= (MATCH_MINUTES + 5) * 60000;

// One division: what the pages say now, plus played matches they no longer list.
export function mergeDivision(old, info, page, now) {
  const teams = { ...(old?.teams ?? {}) };
  for (const m of page.matches) { teams[m.h] = m.home; teams[m.a] = m.away; }
  for (const r of page.table) teams[r.t] = r.name;
  const matches = new Map();
  for (const { home, away, ...m } of page.matches) {
    if (m.hg !== undefined && !finished(m, now)) { delete m.hg; delete m.ag; } // still being played
    matches.set(m.id, { ...matches.get(m.id), ...m });
  }
  for (const m of old?.matches ?? []) if (!matches.has(m.id) && kickoff(m) < now) matches.set(m.id, m);
  return {
    id: info.id, league: info.league, season: info.season, division: info.division, format: info.format, url: info.standingsUrl,
    live: true, teams, table: page.table.map(({ name, ...r }) => r), matches: [...matches.values()].sort(byTime),
  };
}

const strip = (d) => JSON.stringify({ ...d, updated: '' });
export const sameData = (a, b) => Boolean(a && b) && strip(a) === strip(b);

// Every division we could read, the last good copy of any we couldn't, and past seasons.
export function buildData(old, reads, now) {
  const before = new Map((old?.divisions ?? []).map((d) => [d.id, d]));
  const problems = [];
  const divisions = [];
  for (const { info, page, error, keep } of reads) {
    const prev = before.get(info.id);
    if (keep && prev) { divisions.push(prev); continue; } // not asked about this time
    const name = `${info.league} ${info.season} ${info.division}`.trim();
    const broken = error ?? (page.matches.length ? '' : prev?.matches.length ? 'no matches found on its pages' : 'skip');
    if (broken === 'skip') continue; // a division with nothing in it yet
    if (broken) problems.push(`${name}: ${broken}`);
    if (broken && !prev) continue;
    divisions.push(broken ? prev : mergeDivision(prev, info, page, now));
  }
  const have = new Set(divisions.map((d) => d.id));
  for (const d of before.values()) if (!have.has(d.id)) divisions.push(reads.length ? { ...d, live: false } : d);
  const first = (d) => d.matches[0]?.date ?? '';
  divisions.sort((a, b) => Number(b.live) - Number(a.live) || first(b).localeCompare(first(a)) || a.id.localeCompare(b.id));
  const data = { site: 'football5s.spawtz.com', updated: now.toISOString(), divisions: divisions.slice(0, KEEP_DIVISIONS) };
  if (sameData(old, data)) data.updated = old.updated;
  return { data, problems };
}

// ---------- calendars ----------

const stamp = (d) => d.toISOString().replace(/[-:]|\.\d+/g, '');
const icsText = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
function fold(line) { // at most 75 bytes a line, never cutting a character in half
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  return [...out, cur].join('\r\n ');
}

export function calendar(data, team, site) {
  const lines = [];
  let name = '';
  for (const d of data.divisions) {
    if (!d.teams[team]) continue;
    name ||= d.teams[team];
    for (const m of d.matches) {
      if (m.off || !m.time || (m.h !== team && m.a !== team)) continue;
      const start = kickoff(m);
      const played = m.hg !== undefined;
      lines.push('BEGIN:VEVENT', `UID:lg-${m.date}-${m.id}@7steammanager`, `DTSTAMP:${stamp(new Date(data.updated))}`,
        `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + MATCH_MINUTES * 60000))}`,
        `SUMMARY:${icsText(`${d.teams[m.h]} ${played ? `${m.hg}-${m.ag}` : 'v'} ${d.teams[m.a]}`)}`,
        `LOCATION:${icsText(`Trent Park, ${m.pitch}`)}`,
        `DESCRIPTION:${icsText(`Can't make it? Say so on your team page: ${site}?app=1`)}`);
      if (!played) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText('Match tomorrow. Are you in?')}`, 'TRIGGER:-P1D', 'END:VALARM');
      lines.push('END:VEVENT');
    }
  }
  return [...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//7s team manager//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(`${name} matches`)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H', ...lines, 'END:VCALENDAR'].map(fold), ''].join('\r\n');
}

// ---------- the command ----------

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (tries >= 3) throw e;
      await pause(4000 * tries);
    }
  }
}

const waitingToday = (d, now) => d.live && d.matches.some((m) => m.hg === undefined && !m.off && finished(m, now) && now - kickoff(m) < 8 * 3600000);

async function main(args) {
  const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : ''; };
  const out = arg('--out') || 'site';
  const live = arg('--live').replace(/\/$/, '');
  const now = new Date();
  let old = null;
  try { old = JSON.parse(arg('--old') ? readFileSync(arg('--old'), 'utf8') : await get(`${live}/league.json?t=${now.getTime()}`)); } catch (e) { console.log(`No published copy to start from (${e.message})`); }

  const quick = args.includes('--quick') && old;
  const problems = [];
  let list = [];
  if (quick && !old.divisions.some((d) => waitingToday(d, now))) console.log('Match evening: no scores to wait for right now.');
  else {
    try {
      list = parseLeagueList(await get(LIST));
      if (!list.length) problems.push('League list: no Trent Park leagues found on the page');
    } catch (e) { problems.push(`League list: ${e.message}`); }
  }
  const reads = [];
  for (const info of list) {
    const prev = old?.divisions.find((d) => d.id === info.id);
    if (quick && prev && !waitingToday(prev, now)) { reads.push({ info, keep: true }); continue; }
    try {
      await pause(1500);
      const fixtures = await get(info.fixturesUrl);
      await pause(1500);
      const standings = await get(info.standingsUrl);
      reads.push({ info, page: { matches: [...parseMatches(fixtures), ...parseMatches(standings)], table: parseTable(standings) } });
    } catch (e) { reads.push({ info, error: e.message }); }
  }
  const built = buildData(old, reads, now);
  problems.push(...built.problems);

  mkdirSync(`${out}/cal`, { recursive: true });
  writeFileSync(`${out}/league.json`, `${JSON.stringify(built.data)}\n`);
  const teams = new Set(built.data.divisions.flatMap((d) => (d.live ? Object.keys(d.teams) : [])));
  for (const t of teams) writeFileSync(`${out}/cal/${t}.ics`, calendar(built.data, t, `${live}/`));

  const changed = !sameData(old, built.data);
  for (const d of built.data.divisions) console.log(`${d.live ? 'live' : 'past'}  ${d.league} ${d.season} ${d.division}: ${Object.keys(d.teams).length} teams, ${d.matches.length} matches, ${d.matches.filter((m) => m.hg !== undefined).length} scores`);
  console.log(changed ? 'Something changed.' : 'Nothing changed.');
  for (const p of problems) console.log(`::warning::${p}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nproblems=${problems.join('; ').replace(/[\r\n]+/g, ' ')}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
