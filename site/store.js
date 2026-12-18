// Where the team's data lives. Uses the artifact database (claude.use("db"))
// when the page runs on claude.ai, and this browser's localStorage otherwise.
// The app only sees `state` and the save functions below.

import { normalisePlayer, normaliseFixture } from './logic.js';

const KEY = 'sevens-team-v1';
const NOTES = {
  local: 'Your changes are saved in this browser only.',
  slow: 'Can’t reach your saved squad yet. Changes are kept in this browser for now.',
  stale: 'Can’t reach your saved squad yet. What you see may be out of date.',
  back: 'Connected. Showing your saved squad.',
  lost: 'Lost the connection to your saved squad. Changes may not save.',
  readOnly: 'You can view this squad but not change it.',
  full: 'Storage is full. Delete some old matches to save more.',
  failed: 'Couldn’t save that change. Check your connection and try again.',
};

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function newId() {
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

export function createStore(onChange, opts = {}) {
  const {
    getClaude = () => globalThis.claude,
    storage = browserStorage(),
    waitMs = 1500,
    timeoutMs = 10000,
  } = opts;

  const state = { mode: 'loading', readOnly: false, team: { name: '' }, players: [], fixtures: [], note: '' };
  let db = null;
  let timer = null;
  const queues = new Map();
  const emit = () => onChange(state);

  // ---- local mode ----
  function readLocal() {
    try { return JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
  }
  function persist() {
    try { storage?.setItem(KEY, JSON.stringify({ team: state.team, players: state.players, fixtures: state.fixtures })); } catch { /* storage full or blocked */ }
  }
  function goLocal(note) {
    const saved = readLocal();
    Object.assign(state, {
      mode: 'local',
      note,
      team: saved.team ?? { name: '' },
      players: (Array.isArray(saved.players) ? saved.players : []).map(normalisePlayer).sort(byName),
      fixtures: (Array.isArray(saved.fixtures) ? saved.fixtures : []).map(normaliseFixture),
    });
    emit();
  }

  // ---- cloud mode ----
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
    db.collection('players').onSnapshot((snap) => {
      settle(snap);
      state.players = snap.docs.map((s) => normalisePlayer({ ...s.data(), id: s.id })).sort(byName);
      emit();
    }, lost);
    db.collection('fixtures').onSnapshot((snap) => {
      settle(snap);
      state.fixtures = snap.docs.map((s) => normaliseFixture({ ...s.data(), id: s.id }));
      emit();
    }, lost);
    db.doc('settings/team').onSnapshot((snap) => {
      settle(snap);
      state.team = { name: snap.exists && typeof snap.data().name === 'string' ? snap.data().name.slice(0, 40) : '' };
      emit();
    }, lost);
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
    const old = state.players.find((p) => p.id === pid);
    const body = { ...withoutSample(old ?? {}), ...data, added: old?.added ?? new Date().toISOString() };
    delete body.id;
    const ok = await write(`players/${pid}`, () => db.doc(`players/${pid}`).set(body),
      () => { upsert(state.players, pid, body); state.players.sort(byName); });
    return ok ? pid : null;
  }

  function deletePlayer(id) {
    return write(`players/${id}`, () => db.doc(`players/${id}`).delete(),
      () => { state.players = state.players.filter((p) => p.id !== id); });
  }

  async function saveFixture(id, data) {
    const fid = id ?? newId();
    const body = withoutSample({ ...data });
    delete body.id;
    const ok = await write(`fixtures/${fid}`, () => db.doc(`fixtures/${fid}`).set(body),
      () => upsert(state.fixtures, fid, body));
    return ok ? fid : null;
  }

  function setAvailability(fixtureId, playerId, value) {
    return write(`fixtures/${fixtureId}`,
      () => db.doc(`fixtures/${fixtureId}`).update({ availability: { [playerId]: value } }),
      () => {
        const f = state.fixtures.find((x) => x.id === fixtureId);
        if (f) f.availability = { ...(f.availability ?? {}), [playerId]: value };
      });
  }

  function deleteFixture(id) {
    return write(`fixtures/${id}`, () => db.doc(`fixtures/${id}`).delete(),
      () => { state.fixtures = state.fixtures.filter((f) => f.id !== id); });
  }

  function saveTeamName(name) {
    const body = { name: String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) };
    return write('settings/team', () => db.doc('settings/team').set(body), () => { state.team = body; });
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

  // Turn editing on or off from outside (e.g. after a sign-in), with a note to show.
  function setEditable(on, note = '') {
    state.readOnly = !on;
    state.note = note;
    emit();
  }

  const started = start();
  return { state, started, savePlayer, deletePlayer, saveFixture, setAvailability, deleteFixture, saveTeamName, setEditable };
}
