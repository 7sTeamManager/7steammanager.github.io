// Where the team's data lives. Uses a shared database (the claude.ai artifact
// database, or Firebase on the GitHub Pages site) when there is one, and this
// browser's localStorage otherwise. The app only sees `state` and the save
// functions below. `state.fixtures` is the saved matches joined with the
// automatic ones (league or weekly); only real changes are ever saved.
import { normalisePlayer, normaliseFixture, normaliseTeam, normaliseAccess } from './logic.js';
import { leagueMatches, weeklyMatches, mergeFixtures, withRegulars } from './auto.js';

const KEY = 'sevens-team-v1';
const NOTES = {
  local: 'Your changes are saved in this browser only.',
  slow: 'Can’t reach your saved squad yet. Changes are kept in this browser for now.',
  stale: 'Can’t reach your saved squad yet. What you see may be out of date.',
  back: 'Connected. Showing your saved squad.',
  lost: 'Lost the connection to your saved squad. Changes may not save.',
  readOnly: 'You can view this squad but not change it.',
  viewOnly: 'View only. Only this team’s managers can make changes.',
  full: 'Storage is full. Delete some old matches to save more.',
  failed: 'Couldn’t save that change. Check your connection and try again.',
  deadLink: 'This link has been replaced or switched off. Ask your manager for the new one.',
};

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function newId() {
  try { return crypto.randomUUID().replace(/-/g, '').slice(0, 16); }
  catch { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
}

// A long random key for the players' link (about 124 bits).
function newKey() {
  const a = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(a, (n) => (n % 36).toString(36)).join('');
}

const localDay = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(get, ms) {
  for (let t = 0; ; t += 50) {
    const v = get();
    if (v || t >= ms) return v;
    await wait(Math.min(50, ms));
  }
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const withoutSample = ({ sample, ...rest }) => rest;
const details = ({ date, time, opponent, venue }) => ({ date, time, opponent, venue });
const TEAM_EXTRAS = ['badge', 'league', 'weekly', 'noLeague'];
const cleanRatings = (map) => {
  const out = {};
  for (const [id, v] of Object.entries(map ?? {})) {
    const n = Math.round(Number(v));
    if (n >= 1 && n <= 5) out[id] = n;
  }
  return out;
};

export function createStore(onChange, opts = {}) {
  const {
    getClaude = () => globalThis.claude,
    storage = browserStorage(),
    waitMs = 1500,
    timeoutMs = 10000,
    paths = { players: 'players', fixtures: 'fixtures', team: 'settings/team' },
    privatePaths = null, // { access, ratings, link }: team pages, where managers, ratings and the players' key are private
    knockPath = '', // where a player's save shows its key
    playerKey = '', // the key from a players' link, if the page was opened with one
    today = localDay,
  } = opts;

  const state = {
    mode: 'loading', readOnly: Boolean(privatePaths), note: '',
    team: normaliseTeam(null), teamMissing: false,
    players: [], fixtures: [],
    user: null, access: null, ratings: {}, ratingsReady: !privatePaths,
    synced: false, // squad, matches and team have all arrived from the database
    league: null, playersKey: '', linkReady: false, canReply: Boolean(playerKey && knockPath),
  };
  let db = null;
  let timer = null;
  let rawPlayers = [];
  let rawFixtures = [];
  let teamRaw = {};
  let privateUnsubs = [];
  const queues = new Map();
  const emit = () => onChange(state);
  const teamMode = () => Boolean(privatePaths && db);

  function refreshPlayers() {
    state.players = (teamMode()
      ? rawPlayers.map((p) => ({ ...p, rating: state.ratings[p.id] ?? 3 }))
      : rawPlayers.slice()).sort(byName);
    refreshFixtures();
  }

  function refreshFixtures() {
    const { league, weekly, format } = state.team;
    const auto = league ? leagueMatches(state.league, league, format) : weeklyMatches(weekly, today());
    state.fixtures = withRegulars(mergeFixtures(rawFixtures, auto), state.players);
  }

  function isManager() {
    return Boolean(state.user?.email && state.access?.managers.includes(state.user.email));
  }

  function applyAccess() {
    if (!privatePaths) return;
    state.readOnly = !isManager();
    if (state.readOnly && !state.canReply && (!state.note || state.note === NOTES.readOnly)) state.note = NOTES.viewOnly;
    if (!state.readOnly && state.note === NOTES.viewOnly) state.note = '';
  }

  // ---- local mode ----
  function readLocal() {
    try { return JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
  }
  function persist() {
    try { storage?.setItem(KEY, JSON.stringify({ team: state.team, players: state.players, fixtures: rawFixtures })); } catch { /* storage full or blocked */ }
  }
  function goLocal(note) {
    const saved = readLocal();
    rawPlayers = (Array.isArray(saved.players) ? saved.players : []).map(normalisePlayer);
    rawFixtures = (Array.isArray(saved.fixtures) ? saved.fixtures : []).map(normaliseFixture);
    Object.assign(state, {
      mode: 'local',
      note,
      readOnly: false,
      team: normaliseTeam(saved.team),
    });
    refreshPlayers();
    emit();
  }

  // ---- shared database ----
  function subscribePrivate() {
    for (const u of privateUnsubs) u();
    privateUnsubs = [];
    state.access = null;
    state.ratings = {};
    state.ratingsReady = !privatePaths;
    state.playersKey = '';
    state.linkReady = false;
    if (!(db && privatePaths && state.user)) return;
    privateUnsubs.push(db.doc(privatePaths.access).onSnapshot((snap) => {
      state.access = snap.exists ? normaliseAccess(snap.data()) : null;
      applyAccess();
      emit();
    }, () => { state.access = null; applyAccess(); emit(); }));
    privateUnsubs.push(db.doc(privatePaths.ratings).onSnapshot((snap) => {
      state.ratings = cleanRatings(snap.exists ? snap.data().ratings : {});
      state.ratingsReady = true;
      refreshPlayers();
      emit();
    }, () => {}));
    if (privatePaths.link) {
      privateUnsubs.push(db.doc(privatePaths.link).onSnapshot((snap) => {
        state.playersKey = snap.exists ? String(snap.data().key ?? '') : '';
        state.linkReady = true;
        emit();
      }, () => {}));
    }
  }

  function connect(d) {
    const wasLocal = state.mode === 'local';
    db = d;
    const settle = (snap) => {
      if (!snap.metadata?.fromCache) {
        clearTimeout(timer);
        if (state.note === NOTES.slow || state.note === NOTES.stale) state.note = '';
      }
      state.mode = 'cloud';
    };
    const arrived = new Set();
    const got = (what, snap) => {
      settle(snap);
      if (!snap.metadata?.fromCache) arrived.add(what);
      state.synced = arrived.size === 3;
    };
    const lost = () => {
      if (state.mode === 'loading') state.mode = 'cloud';
      state.note = NOTES.lost;
      emit();
    };
    if (wasLocal) state.note = NOTES.back;
    applyAccess();
    db.collection(paths.players).onSnapshot((snap) => {
      got('players', snap);
      rawPlayers = snap.docs.map((s) => normalisePlayer({ ...s.data(), id: s.id }));
      refreshPlayers();
      emit();
    }, lost);
    db.collection(paths.fixtures).onSnapshot((snap) => {
      got('fixtures', snap);
      rawFixtures = snap.docs.map((s) => normaliseFixture({ ...s.data(), id: s.id }));
      refreshFixtures();
      emit();
    }, lost);
    db.doc(paths.team).onSnapshot((snap) => {
      got('team', snap);
      teamRaw = snap.exists ? { ...snap.data() } : {};
      state.team = normaliseTeam(teamRaw);
      state.teamMissing = !snap.exists;
      refreshFixtures();
      emit();
    }, lost);
    subscribePrivate();
  }

  // One write at a time per document.
  function queue(path, fn) {
    const next = (queues.get(path) ?? Promise.resolve()).catch(() => {}).then(fn);
    queues.set(path, next);
    return next;
  }

  async function write(path, cloudOp, localOp) {
    if (state.readOnly) return false;
    if (!db) { localOp(); persist(); emit(); return true; }
    try {
      await queue(path, cloudOp);
      return true;
    } catch (e) {
      if (e?.code === 'invalid_argument') { state.readOnly = true; state.note = NOTES.readOnly; }
      else if (e?.code === 'quota_exceeded') state.note = NOTES.full;
      else state.note = NOTES.failed;
      emit();
      return false;
    }
  }

  const upsert = (list, id, body) => {
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list[i] = { id, ...body }; else list.push({ id, ...body });
  };

  async function savePlayer(id, data) {
    const pid = id ?? newId();
    const path = `${paths.players}/${pid}`;
    const old = rawPlayers.find((p) => p.id === pid);
    const body = { ...withoutSample(old ?? {}), ...data, added: old?.added ?? new Date().toISOString() };
    delete body.id;
    if (teamMode()) {
      const { rating, ...pub } = body;
      if (!await write(path, () => db.doc(path).set(pub), () => {})) return null;
      if (rating !== undefined) {
        await write(privatePaths.ratings, () => db.doc(privatePaths.ratings).merge({ ratings: { [pid]: rating } }), () => {});
      }
      return pid;
    }
    const ok = await write(path, () => db.doc(path).set(body), () => { upsert(rawPlayers, pid, body); refreshPlayers(); });
    return ok ? pid : null;
  }

  function deletePlayer(id) {
    const path = `${paths.players}/${id}`;
    return write(path, () => db.doc(path).delete(), () => { rawPlayers = rawPlayers.filter((p) => p.id !== id); refreshPlayers(); });
  }

  // Only what belongs in the record: nothing the app worked out for the screen.
  // Once there's a result, who was in is settled and the match is closed.
  function fixtureBody({ id, sample, source, assumed, leagueScore, score, ...body }) {
    if (body.result) return { ...body, closed: true };
    const { closed, ...open } = body;
    if (!assumed?.length) return open;
    return { ...open, availability: Object.fromEntries(Object.entries(open.availability).filter(([pid]) => !assumed.includes(pid))) };
  }

  async function saveFixture(id, data) {
    const fid = id ?? newId();
    const path = `${paths.fixtures}/${fid}`;
    const body = fixtureBody(data);
    const ok = await write(path, () => db.doc(path).set(body), () => { upsert(rawFixtures, fid, normaliseFixture(body)); refreshFixtures(); });
    return ok ? fid : null;
  }

  // Adds to a saved match. An automatic match gets its record on the first change,
  // with its details, so it still makes sense if the league stops listing it.
  function patchFixture(id, patch) {
    const path = `${paths.fixtures}/${id}`;
    const known = rawFixtures.find((f) => f.id === id);
    const shown = state.fixtures.find((f) => f.id === id);
    const full = known?.date || !shown ? patch : { ...details(shown), ...patch };
    return write(path, () => {
      const doc = db.doc(path);
      if (known) return doc.update(full);
      return doc.merge ? doc.merge(full) : doc.set(full);
    }, () => showPatch(id, full));
  }

  // Shows a change straight away, before the database answers.
  function showPatch(id, patch) {
    const old = rawFixtures.find((f) => f.id === id);
    const { availability, ...rest } = patch;
    const next = normaliseFixture({ ...old, ...rest, id, availability: { ...old?.availability, ...availability } });
    rawFixtures = old ? rawFixtures.map((f) => (f === old ? next : f)) : [...rawFixtures, next];
    refreshFixtures();
  }

  // Shows the tap straight away (so quick taps build on each other), then saves it.
  function setAvailability(fixtureId, playerId, value, extra = {}) {
    if (state.readOnly) return Promise.resolve(false);
    const patch = { availability: { [playerId]: value }, ...extra };
    const saving = patchFixture(fixtureId, patch);
    if (db) { showPatch(fixtureId, patch); emit(); }
    return saving;
  }

  const saveLineup = (id, lineup) => patchFixture(id, { lineup });
  const setOff = (id, off) => patchFixture(id, { off });

  // Files finished league matches: the final score and who was in, so later
  // changes to the squad or the league's site can't rewrite history.
  async function closeMatches() {
    if (state.readOnly || !db || !state.synced) return;
    for (const f of [...state.fixtures]) {
      const known = rawFixtures.some((r) => r.id === f.id);
      if (!f.leagueScore || f.closed || f.date >= today() || !(known || f.assumed.length)) continue;
      if (!await patchFixture(f.id, { ...details(f), availability: f.availability, result: f.result, closed: true })) return;
    }
  }

  function deleteFixture(id) {
    const path = `${paths.fixtures}/${id}`;
    return write(path, () => db.doc(path).delete(), () => { rawFixtures = rawFixtures.filter((f) => f.id !== id); refreshFixtures(); });
  }

  // ---- the players' link ----
  // A player's change is saved together with a private note holding the link's
  // key; the database rules accept the change only if that key is right.
  async function playerSave(path, data) {
    if (!state.canReply || !db) return false;
    try {
      await queue(path, () => db.batch([{ path: knockPath, data: { key: playerKey, at: db.now() } }, { path, data, merge: true }]));
      return true;
    } catch (e) {
      if (e?.code === 'invalid_argument') { state.canReply = false; state.note = NOTES.deadLink; } else state.note = NOTES.failed;
      return false;
    }
  }

  async function reply(fixtureId, playerId, value) {
    if (!state.readOnly) return setAvailability(fixtureId, playerId, value);
    if (!state.canReply || !db) return false;
    const before = rawFixtures;
    showPatch(fixtureId, { availability: { [playerId]: value } });
    emit();
    const ok = await playerSave(`${paths.fixtures}/${fixtureId}`, { availability: { [playerId]: value } });
    if (!ok) { rawFixtures = before; refreshFixtures(); }
    emit();
    return ok;
  }

  async function joinSquad({ name, pos }) {
    if (!state.readOnly) return savePlayer(null, { name, pos, rating: 3 });
    const id = newId();
    const ok = await playerSave(`${paths.players}/${id}`, { name, pos, added: new Date().toISOString() });
    emit();
    return ok ? id : null;
  }

  async function setRegular(playerId, on) {
    const regular = on ? today() : '';
    const path = `${paths.players}/${playerId}`;
    if (state.readOnly) { const ok = await playerSave(path, { regular }); emit(); return ok; }
    return write(path, () => db.doc(path).update({ regular }), () => {
      rawPlayers = rawPlayers.map((p) => (p.id === playerId ? normalisePlayer({ ...p, regular }) : p));
      refreshPlayers();
    });
  }

  // Makes the players' link, or a new one that stops the old one working. '' if it can't yet.
  async function makePlayersLink() {
    if (!db || !privatePaths?.link || !isManager()) return '';
    const key = newKey();
    try { await db.doc(privatePaths.link).set({ key, created: new Date().toISOString() }); } catch { return ''; }
    state.playersKey = key;
    emit();
    return key;
  }

  // The league's published data (league.json).
  function setLeague(data) {
    state.league = data;
    refreshFixtures();
    emit();
  }

  // Rename or change format, keeping everything else on the team document (its owner).
  function saveTeam(fields) {
    const merged = { ...teamRaw, ...state.team, ...fields };
    if ('format' in fields && !('formation' in fields) && Number(fields.format) !== state.team.format) delete merged.formation;
    if ('format' in fields && !('bench' in fields) && Number(fields.format) !== state.team.format) delete merged.bench;
    const { ownerUid, ...clean } = normaliseTeam(merged);
    const body = { ...teamRaw, ...clean };
    for (const k of TEAM_EXTRAS) if (!(k in clean)) delete body[k];
    return write(paths.team, () => db.doc(paths.team).set(body), () => { state.team = normaliseTeam(body); refreshFixtures(); });
  }
  const saveTeamName = (name) => saveTeam({ name });

  function saveAccess(access) {
    if (!privatePaths) return Promise.resolve(false);
    return write(privatePaths.access, () => db.doc(privatePaths.access).set(access), () => {});
  }

  // Turn editing on or off from outside, with a note to show.
  function setEditable(on, note = '') {
    state.readOnly = !on;
    state.note = note;
    emit();
  }

  // Who is signed in (team pages): decides whether this viewer is a manager.
  function setUser(user) {
    state.user = user ? { uid: String(user.uid), email: String(user.email ?? '').trim().toLowerCase(), name: String(user.displayName ?? '') } : null;
    subscribePrivate();
    applyAccess();
    refreshPlayers();
    emit();
  }

  async function start() {
    const claude = await waitFor(getClaude, waitMs);
    if (typeof claude?.use !== 'function') return goLocal(NOTES.local);
    timer = setTimeout(() => {
      if (!db) return goLocal(NOTES.slow);
      if (state.mode === 'loading') state.mode = 'cloud';
      state.note = NOTES.stale;
      emit();
    }, timeoutMs);
    let d = null;
    try { d = await claude.use('db'); } catch { d = null; }
    if (!d) {
      clearTimeout(timer);
      if (state.mode !== 'local') goLocal(NOTES.local);
      return;
    }
    connect(d);
  }

  const started = start();
  return {
    state, started, savePlayer, deletePlayer, saveFixture, setAvailability, deleteFixture,
    saveTeam, saveTeamName, saveAccess, setEditable, setUser, isManager,
    setLeague, saveLineup, setOff, closeMatches, reply, joinSquad, setRegular, makePlayersLink,
  };
}
