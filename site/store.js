// Where the team's data lives. Uses a shared database (the claude.ai artifact
// database, or Firebase on the GitHub Pages site) when there is one, and this
// browser's localStorage otherwise. The app only sees `state` and the save
// functions below.
import { normalisePlayer, normaliseFixture, normaliseTeam, normaliseAccess } from './logic.js';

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
};

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function newId() {
  try { return crypto.randomUUID().replace(/-/g, '').slice(0, 16); }
  catch { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
}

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
    privatePaths = null, // { access, ratings }: team pages, where managers and ratings are private
  } = opts;

  const state = {
    mode: 'loading', readOnly: Boolean(privatePaths), note: '',
    team: normaliseTeam(null), teamMissing: false,
    players: [], fixtures: [],
    user: null, access: null, ratings: {},
  };
  let db = null;
  let timer = null;
  let rawPlayers = [];
  let teamRaw = {};
  let privateUnsubs = [];
  const queues = new Map();
  const emit = () => onChange(state);
  const teamMode = () => Boolean(privatePaths && db);

  function refreshPlayers() {
    state.players = (teamMode()
      ? rawPlayers.map((p) => ({ ...p, rating: state.ratings[p.id] ?? 3 }))
      : rawPlayers.slice()).sort(byName);
  }

  function isManager() {
    return Boolean(state.user?.email && state.access?.managers.includes(state.user.email));
  }

  function applyAccess() {
    if (!privatePaths) return;
    state.readOnly = !isManager();
    if (state.readOnly && (!state.note || state.note === NOTES.readOnly)) state.note = NOTES.viewOnly;
    if (!state.readOnly && state.note === NOTES.viewOnly) state.note = '';
  }

  // ---- local mode ----
  function readLocal() {
    try { return JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
  }
  function persist() {
    try { storage?.setItem(KEY, JSON.stringify({ team: state.team, players: state.players, fixtures: state.fixtures })); } catch { /* storage full or blocked */ }
  }
  function goLocal(note) {
    const saved = readLocal();
    rawPlayers = (Array.isArray(saved.players) ? saved.players : []).map(normalisePlayer);
    Object.assign(state, {
      mode: 'local',
      note,
      readOnly: false,
      team: normaliseTeam(saved.team),
      fixtures: (Array.isArray(saved.fixtures) ? saved.fixtures : []).map(normaliseFixture),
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
    if (!(db && privatePaths && state.user)) return;
    privateUnsubs.push(db.doc(privatePaths.access).onSnapshot((snap) => {
      state.access = snap.exists ? normaliseAccess(snap.data()) : null;
      applyAccess();
      emit();
    }, () => { state.access = null; applyAccess(); emit(); }));
    privateUnsubs.push(db.doc(privatePaths.ratings).onSnapshot((snap) => {
      state.ratings = cleanRatings(snap.exists ? snap.data().ratings : {});
      refreshPlayers();
      emit();
    }, () => {}));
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
    const lost = () => {
      if (state.mode === 'loading') state.mode = 'cloud';
      state.note = NOTES.lost;
      emit();
    };
    if (wasLocal) state.note = NOTES.back;
    applyAccess();
    db.collection(paths.players).onSnapshot((snap) => {
      settle(snap);
      rawPlayers = snap.docs.map((s) => normalisePlayer({ ...s.data(), id: s.id }));
      refreshPlayers();
      emit();
    }, lost);
    db.collection(paths.fixtures).onSnapshot((snap) => {
      settle(snap);
      state.fixtures = snap.docs.map((s) => normaliseFixture({ ...s.data(), id: s.id }));
      emit();
    }, lost);
    db.doc(paths.team).onSnapshot((snap) => {
      settle(snap);
      teamRaw = snap.exists ? { ...snap.data() } : {};
      state.team = normaliseTeam(teamRaw);
      state.teamMissing = !snap.exists;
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

  async function saveFixture(id, data) {
    const fid = id ?? newId();
    const path = `${paths.fixtures}/${fid}`;
    const body = withoutSample({ ...data });
    delete body.id;
    const ok = await write(path, () => db.doc(path).set(body), () => upsert(state.fixtures, fid, body));
    return ok ? fid : null;
  }

  // Shows the tap straight away (so quick taps build on each other), then saves it.
  function setAvailability(fixtureId, playerId, value, extra = {}) {
    const path = `${paths.fixtures}/${fixtureId}`;
    if (!state.readOnly) {
      const f = state.fixtures.find((x) => x.id === fixtureId);
      if (f) Object.assign(f, extra, { availability: { ...(f.availability ?? {}), [playerId]: value } });
      emit();
    }
    return write(path, () => db.doc(path).update({ availability: { [playerId]: value }, ...extra }), () => {});
  }

  function deleteFixture(id) {
    const path = `${paths.fixtures}/${id}`;
    return write(path, () => db.doc(path).delete(), () => { state.fixtures = state.fixtures.filter((f) => f.id !== id); });
  }

  // Rename or change format, keeping everything else on the team document (its owner).
  function saveTeam(fields) {
    const merged = { ...teamRaw, ...state.team, ...fields };
    if ('format' in fields && !('formation' in fields) && Number(fields.format) !== state.team.format) delete merged.formation;
    if ('format' in fields && !('bench' in fields) && Number(fields.format) !== state.team.format) delete merged.bench;
    const { ownerUid, ...clean } = normaliseTeam(merged);
    const body = { ...teamRaw, ...clean };
    if (!clean.badge) delete body.badge;
    return write(paths.team, () => db.doc(paths.team).set(body), () => { state.team = normaliseTeam(body); });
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
  };
}
