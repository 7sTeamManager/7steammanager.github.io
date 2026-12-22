// The autopilot: turns the league's published data (league.json) or a weekly
// slot into matches, joins them with what the team has saved, keeps lineups in
// step with replies, and works out what still needs a person. Pure functions.
import { suggestLineup, availabilitySummary } from './logic.js';

const TBC = 'Opponent to be confirmed';
const NO_NAME = 'Unknown opponent'; // what normaliseFixture puts for a blank opponent
export const versus = (f) => (f.opponent === TBC ? TBC : `vs ${f.opponent}`);
const AUTO_ID = /^(lg|wk)-(\d{4}-\d{2}-\d{2})(?:-(\w+))?$/;
export const isAutoId = (id) => AUTO_ID.test(String(id));

const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const byKickoff = (a, b) => `${a.date} ${a.time || '99:99'}`.localeCompare(`${b.date} ${b.time || '99:99'}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- the league ----------

const divisions = (data) => (Array.isArray(data?.divisions) ? data.divisions : []);
const lastDate = (d) => d.matches.at(-1)?.date ?? '';
const plays = (d, team) => d.matches.some((m) => m.h === team || m.a === team);

// Divisions a team could be playing in now: this format, still going or only just finished.
function currentDivisions(data, format, today) {
  const ours = divisions(data).filter((d) => d.live && d.format === format);
  const going = ours.filter((d) => lastDate(d) >= addDays(today, -30));
  const list = going.length ? going : ours;
  const newest = new Map();
  for (const d of list) if (lastDate(d) > lastDate(newest.get(d.league) ?? { matches: [] })) newest.set(d.league, d);
  return list.filter((d) => d.season === newest.get(d.league)?.season);
}

export function pickerTeams(data, format, today) {
  return currentDivisions(data, format, today).map((d) => ({
    label: [d.division, d.league].filter(Boolean).join(', '),
    teams: Object.entries(d.teams).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

const bareName = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(AFC|FC)(?=.{2})|(?<=.{2})(AFC|FC|CF|CLUB)$/g, '');
export function suggestTeam(data, format, name, today) {
  const wanted = bareName(name);
  if (!wanted) return null;
  return pickerTeams(data, format, today).flatMap((g) => g.teams).find((t) => bareName(t.name) === wanted) ?? null;
}

// Every division this team has played in, newest season first.
const divisionsOf = (data, link, format) => (link?.team
  ? divisions(data).filter((d) => d.format === format && plays(d, link.team)).sort((a, b) => lastDate(b).localeCompare(lastDate(a)))
  : []);
export const currentDivision = (data, link, format) => divisionsOf(data, link, format)[0] ?? null;
export const seasonStart = (data, link, format) => currentDivision(data, link, format)?.matches[0]?.date ?? '';

export function tablePlace(data, link, format) {
  const table = currentDivision(data, link, format)?.table ?? [];
  const i = table.findIndex((r) => r.t === link?.team);
  return i < 0 ? null : { place: i + 1, of: table.length, pts: table[i].pts };
}

export function leagueMatches(data, link, format) {
  return divisionsOf(data, link, format).flatMap((d) => d.matches.filter((m) => m.h === link.team || m.a === link.team).map((m) => {
    const home = m.h === link.team;
    return {
      id: `lg-${m.date}-${m.id}`, date: m.date, time: m.time, venue: ['Trent Park', m.pitch].filter(Boolean).join(', '),
      opponent: d.teams[home ? m.a : m.h] ?? TBC, source: 'league', ...(m.off ? { off: true } : {}),
      score: m.hg === undefined ? null : { gf: home ? m.hg : m.ag, ga: home ? m.ag : m.hg },
    };
  })).sort(byKickoff);
}

// "We play every Sunday at 10:00" -> the next few weeks' matches.
export function weeklyMatches(weekly, today, weeks = 4) {
  if (!weekly) return [];
  const ahead = (weekly.day - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7;
  return Array.from({ length: weeks }, (_, i) => {
    const date = addDays(today, ahead + i * 7);
    return { id: `wk-${date}`, date, time: weekly.time, venue: weekly.venue, opponent: TBC, source: 'weekly', score: null };
  });
}

// Automatic matches joined with the team's saved records. The league decides
// date, time, opponent and score; the saved record adds replies, lineup and scorers.
export function mergeFixtures(saved, auto) {
  const used = new Set();
  const named = (f) => f.opponent && f.opponent !== NO_NAME;
  const out = [];
  for (const a of auto) {
    const sameDay = saved.find((f) => !isAutoId(f.id) && !used.has(f) && f.date === a.date);
    if (a.source === 'weekly' && sameDay) continue; // a match typed in for that day replaces the weekly one
    const own = saved.find((f) => f.id === a.id) ?? (a.source === 'league' ? sameDay : undefined);
    if (own) used.add(own);
    const { score, ...match } = a;
    const f = { availability: {}, result: null, ...own, ...match, id: own?.id ?? a.id };
    if (a.source === 'weekly' && own) {
      if (own.date) f.date = own.date; // moved to another day by the manager
      if (named(own)) f.opponent = own.opponent;
      if (own.time) f.time = own.time;
      if (own.venue) f.venue = own.venue;
    }
    if (own?.off) f.off = true;
    if (score) {
      f.result = { ...score, scorers: own?.result?.scorers ?? {}, assists: own?.result?.assists ?? {} };
      f.leagueScore = true;
    }
    out.push(f);
  }
  const listed = new Set(auto.filter((a) => a.source === 'league').map((a) => a.id.match(AUTO_ID)[3]));
  for (const f of saved) {
    if (used.has(f)) continue;
    const [, kind, date, number] = f.id.match(AUTO_ID) ?? [];
    if (!kind) { out.push({ ...f, source: 'own' }); continue; }
    if (kind === 'lg' && (listed.has(number) || !named(f))) continue; // moved to another day, or not enough to show
    out.push({ ...f, date: f.date || date, opponent: named(f) ? f.opponent : TBC, source: kind === 'lg' ? 'league' : 'weekly' });
  }
  return out.sort(byKickoff);
}

// ---------- replies and lineups ----------

// Players who are "in every week" count as in from the day they ticked it, unless they said otherwise.
export function withRegulars(fixtures, players) {
  const regulars = players.filter((p) => p.regular);
  return fixtures.map((f) => {
    const assumed = f.closed ? [] : regulars.filter((p) => p.regular <= f.date && !(p.id in f.availability)).map((p) => p.id);
    return { ...f, assumed, availability: { ...f.availability, ...Object.fromEntries(assumed.map((id) => [id, 'in'])) } };
  });
}

const lineupKey = (l) => JSON.stringify(l && [l.slots.map((s) => [s.pos, s.id ?? null, Boolean(s.offPos)]), l.subs, l.reserves]);
export const sameLineup = (a, b) => lineupKey(a) === lineupKey(b);

// The manager's saved lineup, put right if replies have changed since: anyone
// who dropped out is replaced from the bench, late replies join the bench.
export function repairLineup(saved, players, availability, counts, bench) {
  const shape = (slots) => slots.map((s) => s.pos).sort().join();
  const wanted = Object.entries(counts).flatMap(([pos, n]) => Array(n).fill(pos)).sort().join();
  if (!saved || shape(saved.slots) !== wanted) return suggestLineup(players, availability, counts, bench);
  const isIn = new Map(players.filter((p) => availability[p.id] === 'in').map((p) => [p.id, p]));
  const slots = saved.slots.map((s) => (isIn.has(s.id) ? { ...s } : { ...s, id: null, offPos: false }));
  const placed = new Set(slots.map((s) => s.id).filter(Boolean));
  const waiting = [...(saved.subs ?? []), ...(saved.reserves ?? [])].filter((id) => isIn.has(id) && !placed.has(id));
  const late = [...isIn.keys()].filter((id) => !placed.has(id) && !waiting.includes(id)).sort((a, b) => isIn.get(a).name.localeCompare(isIn.get(b).name));
  const pool = [...new Set([...waiting, ...late])].map((id) => isIn.get(id));
  const take = (slot, i, offPos) => { slot.id = pool[i].id; slot.offPos = offPos; pool.splice(i, 1); };
  for (const slot of slots) {
    const i = slot.id ? -1 : pool.findIndex((p) => p.pos === slot.pos);
    if (i >= 0) take(slot, i, false);
  }
  const goal = slots.find((s) => s.pos === 'GK');
  if (goal && !goal.id && pool.length) take(goal, pool.length - 1, true);
  for (const slot of slots) if (!slot.id && pool.length) take(slot, 0, true);
  const rest = pool.map((p) => p.id);
  return { slots, subs: rest.slice(0, bench), reserves: rest.slice(bench) };
}

// ---------- what needs a person ----------

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayName = (iso) => DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const longDate = (iso) => `${dayName(iso)} ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const count = (map) => Object.values(map ?? {}).reduce((a, b) => a + b, 0);

// The few things a manager still has to do, most useful first. Empty = nothing.
export function whatNeedsYou({ fixtures, players, team }, today) {
  const out = [];
  const on = fixtures.filter((f) => !f.off);
  const last = on.filter((f) => f.result && f.date <= today && daysBetween(f.date, today) <= 7).at(-1);
  if (last && last.result.gf > 0 && !count(last.result.scorers)) {
    const against = last.opponent === TBC ? `on ${dayName(last.date)}` : `against ${last.opponent}`;
    out.push({ key: 'scorers', id: last.id, text: `Who scored your ${last.result.gf === 1 ? 'goal' : last.result.gf} ${against}?` });
  }
  const unscored = on.filter((f) => !f.result && f.source !== 'league' && f.date < today && daysBetween(f.date, today) <= 14).at(-1);
  if (unscored) {
    const text = unscored.opponent === TBC ? `How did ${dayName(unscored.date)}’s match go?` : `How did you get on against ${unscored.opponent}?`;
    out.push({ key: 'score', id: unscored.id, text });
  }
  const next = on.find((f) => !f.result && f.date >= today);
  if (next && players.length && daysBetween(today, next.date) <= 7) {
    const sum = availabilitySummary(players, next.availability, team.format);
    const day = next.date === today ? 'today' : dayName(next.date);
    const quiet = sum.unknown.length ? `${sum.unknown.length} ${sum.unknown.length === 1 ? 'hasn’t' : 'haven’t'} replied` : '';
    if (sum.short) out.push({ key: 'short', id: next.id, text: `${sum.short} short for ${day}.${quiet ? ` ${quiet}.` : ''}` });
    else if (quiet) out.push({ key: 'replies', id: next.id, text: `${quiet} for ${day}.` });
  }
  return out;
}

// ---------- messages for the group ----------

const nameList = (players, ids) => ids.map((id) => players.find((p) => p.id === id)?.name).filter(Boolean).join(', ');

export function groupMessage({ team, fx, players, lineup, link, today }) {
  const sum = availabilitySummary(players, fx.availability, team.format);
  const away = daysBetween(today, fx.date);
  const when = [away === 0 ? 'Today' : away === 1 ? 'Tomorrow' : longDate(fx.date), fx.time, fx.venue].filter(Boolean).join(', ');
  const title = fx.opponent === TBC ? `${team.name || 'Us'}: next match` : [team.name, fx.opponent].filter(Boolean).join(' v ');
  const lines = [title, when, ''];
  if (!sum.short && away <= 1) {
    const starting = lineup.slots.filter((s) => s.id).map((s) => `${nameList(players, [s.id])}${s.pos === 'GK' ? ' (GK)' : ''}`).join(', ');
    lines.push(`Starting: ${starting}.`);
    const bench = nameList(players, [...(lineup.subs ?? []), ...(lineup.reserves ?? [])]);
    if (bench) lines.push(`Bench: ${bench}.`);
    if (link) lines.push('', `Can’t make it any more? Tap here: ${link}`);
    return lines.join('\n');
  }
  const maybe = sum.maybe.length ? `, ${sum.maybe.length} maybe` : '';
  if (sum.unknown.length === players.length) lines.push(`Who’s in? We need ${team.format}.`);
  else lines.push(`${sum.in.length} in${maybe}. ${sum.short ? `We need ${sum.short} more.` : 'We’ve got a full side.'}`);
  if (sum.unknown.length) lines.push(`Still to reply: ${nameList(players, sum.unknown)}.`);
  lines.push('', link ? `In or out? Tap here: ${link}` : 'In or out? Reply here.');
  return lines.join('\n');
}

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
export function resultMessage({ team, fx, players, place, link }) {
  const { gf, ga, scorers = {} } = fx.result;
  const lines = [`Full time: ${team.name || 'Us'} ${gf}-${ga}${fx.opponent === TBC ? '' : ` ${fx.opponent}`}`];
  const goals = Object.entries(scorers).sort((a, b) => b[1] - a[1])
    .map(([id, n]) => { const p = players.find((x) => x.id === id); return p && `${p.name}${n > 1 ? ` ${n}` : ''}`; }).filter(Boolean).join(', ');
  if (goals) lines.push(`Goals: ${goals}.`);
  if (place) lines.push(`We’re ${ordinal(place.place)} of ${place.of} with ${plural(place.pts, 'point')}.`);
  if (link) lines.push('', link);
  return lines.join('\n');
}
