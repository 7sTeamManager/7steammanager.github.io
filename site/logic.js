// Pure team logic for the 7s team manager. No DOM, no storage: everything
// here takes plain data and returns plain data, so it can be tested in Node.

export const POSITIONS = ['GK', 'DEF', 'MID', 'FWD'];
export const FORMATION = { GK: 1, DEF: 2, MID: 3, FWD: 1 };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESC[c]);
}

export function cleanPlayer(input, existing = [], editingId = null) {
  const name = String(input?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) return { ok: false, error: 'Enter a name' };
  const clash = existing.find((p) => p.id !== editingId && p.name.toLowerCase() === name.toLowerCase());
  if (clash) return { ok: false, error: `${clash.name} is already in the squad` };
  const pos = POSITIONS.includes(input?.pos) ? input.pos : 'MID';
  const n = Number.parseFloat(input?.rating);
  const rating = Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : 3;
  return { ok: true, player: { name, pos, rating } };
}

// A score box: whole number 0–99, typed or numeric. Returns null when invalid.
function wholeNumber(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
}

function cleanCounts(map) {
  const out = {};
  for (const [id, v] of Object.entries(map ?? {})) {
    const n = wholeNumber(v);
    if (n) out[id] = n;
  }
  return out;
}

const sum = (map) => Object.values(map).reduce((a, b) => a + b, 0);

export function cleanResult(input) {
  const gf = wholeNumber(input?.gf);
  const ga = wholeNumber(input?.ga);
  if (gf === null || ga === null) return { ok: false, error: 'Enter the score as whole numbers' };
  const scorers = cleanCounts(input.scorers);
  const assists = cleanCounts(input.assists);
  if (sum(scorers) > gf) return { ok: false, error: `That's more goals for scorers than the ${gf} you scored` };
  if (sum(assists) > gf) return { ok: false, error: `That's more assists than the ${gf} goals you scored` };
  return { ok: true, result: { gf, ga, scorers, assists } };
}

const CYCLE = { in: 'maybe', maybe: 'out', out: 'in' };

export function nextAvailability(current) {
  return CYCLE[current] ?? 'in';
}

// ---------- Match day ----------

export function availabilitySummary(players, availability = {}, needed = 7) {
  const out = { in: [], maybe: [], out: [], unknown: [] };
  for (const p of players) (out[availability[p.id]] ?? out.unknown).push(p.id);
  return { ...out, short: Math.max(0, needed - out.in.length) };
}

const byRatingThenName = (a, b) => b.rating - a.rating || a.name.localeCompare(b.name);

export function suggestLineup(players, availability = {}, formation = FORMATION, bench = Infinity) {
  let pool = players.filter((p) => availability[p.id] === 'in').sort(byRatingThenName);
  const slots = [];
  for (const pos of POSITIONS) for (let i = 0; i < (formation[pos] ?? 0); i++) slots.push({ pos, id: null, offPos: false });
  const take = (p, slot, offPos) => { slot.id = p.id; slot.offPos = offPos; pool = pool.filter((x) => x !== p); };

  // 1. Natural positions, best first.
  for (const slot of slots) {
    const p = pool.find((x) => x.pos === slot.pos);
    if (p) take(p, slot, false);
  }
  // 2. Nobody natural in goal: the lowest-rated spare player goes in.
  const gk = slots.find((s) => s.pos === 'GK');
  if (gk && !gk.id && pool.length) take(pool[pool.length - 1], gk, true);
  // 3. Remaining gaps get the best spare players, flagged as out of position.
  for (const slot of slots) if (!slot.id && pool.length) take(pool[0], slot, true);

  const spare = pool.map((p) => p.id);
  return { slots, subs: spare.slice(0, bench), reserves: spare.slice(bench) };
}

const kickoff = (f) => `${f.date} ${f.time || '99:99'}`;

export function nextFixture(fixtures, today) {
  return fixtures
    .filter((f) => !f.result && !f.off && f.date >= today)
    .sort((a, b) => kickoff(a).localeCompare(kickoff(b)))[0] ?? null;
}

// ---------- Teams and stats ----------

export function splitTeams(players, ids) {
  const chosen = players.filter((p) => ids.includes(p.id));
  const order = [
    ...chosen.filter((p) => p.pos === 'GK').sort(byRatingThenName),
    ...chosen.filter((p) => p.pos !== 'GK').sort(byRatingThenName),
  ];
  const max = Math.ceil(chosen.length / 2);
  const t = { a: [], b: [], ratingA: 0, ratingB: 0 };
  for (const p of order) {
    let side;
    if (t.a.length >= max) side = 'b';
    else if (t.b.length >= max) side = 'a';
    else if (t.ratingA !== t.ratingB) side = t.ratingA < t.ratingB ? 'a' : 'b';
    else side = t.b.length < t.a.length ? 'b' : 'a';
    t[side].push(p.id);
    if (side === 'a') t.ratingA += p.rating; else t.ratingB += p.rating;
  }
  return t;
}

const playedInOrder = (fixtures) => fixtures.filter((f) => f.result).sort((a, b) => kickoff(a).localeCompare(kickoff(b)));

export function teamRecord(fixtures) {
  const r = { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0, form: [] };
  for (const { result: { gf, ga } } of playedInOrder(fixtures)) {
    const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
    r.played++; r.gf += gf; r.ga += ga;
    if (res === 'W') r.won++; else if (res === 'D') r.drawn++; else r.lost++;
    r.form.push(res);
  }
  r.gd = r.gf - r.ga;
  r.points = r.won * 3 + r.drawn;
  r.form = r.form.slice(-5);
  return r;
}

export function playerStats(players, fixtures) {
  const rows = new Map(players.map((p) => [p.id, { id: p.id, name: p.name, apps: 0, goals: 0, assists: 0 }]));
  for (const f of fixtures) {
    if (!f.result) continue;
    for (const [id, v] of Object.entries(f.availability ?? {})) if (v === 'in' && rows.has(id)) rows.get(id).apps++;
    for (const [id, n] of Object.entries(f.result.scorers ?? {})) if (rows.has(id)) rows.get(id).goals += n;
    for (const [id, n] of Object.entries(f.result.assists ?? {})) if (rows.has(id)) rows.get(id).assists += n;
  }
  return [...rows.values()].sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name));
}

// ---------- Records read from storage ----------
// Shared data can be edited by others or by older versions: repair it so
// rendering never meets a bad position, rating, date or score.

const str = (v, max = 60) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

export function normalisePlayer(raw) {
  const n = Number.parseFloat(raw?.rating);
  const out = {
    id: String(raw?.id ?? ''),
    name: str(raw?.name, 40) || 'Unnamed player',
    pos: POSITIONS.includes(raw?.pos) ? raw.pos : 'MID',
    rating: Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : 3,
  };
  if (raw?.sample) out.sample = true;
  if (raw?.added) out.added = str(raw.added);
  if (DATE.test(raw?.regular)) out.regular = raw.regular; // "in every week", from this date
  return out;
}

export function normaliseFixture(raw) {
  const date = str(raw?.date);
  const time = str(raw?.time);
  const availability = {};
  for (const [id, v] of Object.entries(raw?.availability ?? {})) if (v in CYCLE) availability[id] = v;
  const r = raw?.result ? cleanResult(raw.result) : null;
  const out = {
    id: String(raw?.id ?? ''),
    date: DATE.test(date) ? date : '',
    time: TIME.test(time) ? time : '',
    opponent: str(raw?.opponent, 50) || 'Unknown opponent',
    venue: str(raw?.venue, 50),
    availability,
    result: r?.ok ? r.result : null,
  };
  const lineup = normaliseLineup(raw?.lineup);
  if (lineup) out.lineup = lineup;
  if (raw?.sample) out.sample = true;
  if (raw?.off === true) out.off = true; // no game that week
  if (raw?.closed === true) out.closed = true; // finished and filed: replies are final
  return out;
}

// ---------- Team pages: formats, teams, managers ----------

// Formats, their formations (written back to front, keeper not counted),
// the default shape and a default bench size. Managers can change both.
export const FORMATS = {
  5: { formations: ['1-2-1', '2-2', '2-1-1', '1-1-2', '3-1'], default: '1-2-1', bench: 3 },
  7: { formations: ['2-3-1', '3-2-1', '3-1-2', '2-1-2-1', '2-2-2', '1-3-2'], default: '2-3-1', bench: 5 },
  11: {
    formations: ['4-4-2', '4-3-3', '4-2-3-1', '4-5-1', '4-1-4-1', '4-4-1-1', '4-3-2-1', '4-1-2-1-2', '3-5-2', '3-4-3', '3-4-1-2', '5-3-2', '5-4-1'],
    default: '4-4-2',
    bench: 7,
  },
};
const toFormat = (v) => (Number(v) in FORMATS ? Number(v) : 7);
const MAX_BENCH = 12;

// '4-2-3-1' -> keeper, then the back line as defence, the front line as attack, lines between as midfield.
export function formationRows(name) {
  const lines = String(name).split('-').map(Number);
  return [{ pos: 'GK', count: 1 }, ...lines.map((count, i) => ({
    pos: i === 0 ? 'DEF' : i === lines.length - 1 ? 'FWD' : 'MID',
    count,
  }))];
}

export function formationCounts(name) {
  const c = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const r of formationRows(name)) c[r.pos] += r.count;
  return c;
}

const pickFormation = (format, name) => (FORMATS[format].formations.includes(name) ? name : FORMATS[format].default);
export const formationFor = (format, name) => formationCounts(pickFormation(toFormat(format), name));

export function cleanTeam(input) {
  const name = String(input?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) return { ok: false, error: 'Enter a team name' };
  return { ok: true, team: { name, format: toFormat(input?.format) } };
}

// A team badge: a small square picture kept as a data URL (jpeg, png or webp only).
export const MAX_BADGE = 30000;
const BADGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export const validBadge = (v) => typeof v === 'string' && v.length <= MAX_BADGE && BADGE.test(v);

export function teamInitials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function normaliseTeam(raw) {
  const format = toFormat(raw?.format);
  const b = Number.parseInt(raw?.bench, 10);
  const team = {
    name: str(raw?.name, 40),
    format,
    formation: pickFormation(format, raw?.formation),
    bench: Number.isFinite(b) ? Math.min(MAX_BENCH, Math.max(0, b)) : FORMATS[format].bench,
    ownerUid: str(raw?.ownerUid, 128),
  };
  if (validBadge(raw?.badge)) team.badge = raw.badge;
  if (/^\d{1,12}$/.test(raw?.league?.team ?? '')) team.league = { team: String(raw.league.team), name: str(raw.league.name, 60) };
  if (raw?.noLeague === true) team.noLeague = true;
  const day = Number.parseInt(raw?.weekly?.day, 10);
  if (day >= 0 && day <= 6) team.weekly = { day, time: TIME.test(raw.weekly.time) ? raw.weekly.time : '', venue: str(raw.weekly.venue, 50) };
  return team;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function cleanEmail(v) {
  const e = String(v ?? '').trim().toLowerCase();
  return EMAIL.test(e) && e.length <= 254 ? e : null;
}

export const MAX_MANAGERS = 10;

export function normaliseAccess(raw) {
  const ownerEmail = cleanEmail(raw?.ownerEmail);
  if (!ownerEmail) return null;
  const list = Array.isArray(raw.managers) ? raw.managers.map(cleanEmail).filter(Boolean) : [];
  return { ownerEmail, managers: [...new Set([ownerEmail, ...list])] };
}

export function addManager(access, email) {
  const e = cleanEmail(email);
  if (!e) return { ok: false, error: 'Enter a valid email address' };
  if (access.managers.includes(e)) return { ok: false, error: `${e} is already a manager` };
  if (access.managers.length >= MAX_MANAGERS) return { ok: false, error: `A team can have up to ${MAX_MANAGERS} managers` };
  return { ok: true, access: { ...access, managers: [...access.managers, e] } };
}

export function removeManager(access, email) {
  const e = cleanEmail(email);
  if (e === access.ownerEmail) return { ok: false, error: 'The person who created the team stays a manager' };
  return { ok: true, access: { ...access, managers: access.managers.filter((m) => m !== e) } };
}

const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

function normaliseLineup(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.slots)) return undefined;
  return {
    slots: raw.slots.slice(0, 11).map((s) => ({
      pos: POSITIONS.includes(s?.pos) ? s.pos : 'MID',
      id: typeof s?.id === 'string' && s.id ? s.id : null,
      offPos: typeof s?.id === 'string' && s.id ? Boolean(s.offPos) : false,
    })),
    subs: ids(raw.subs),
    reserves: ids(raw.reserves),
  };
}
