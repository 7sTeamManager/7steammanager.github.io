// Creating teams and keeping each person's "My teams" list (team pages on Firebase).
import { cleanTeam, cleanEmail, normaliseTeam, validBadge } from './logic.js';
import { newId } from './store.js';

export async function createTeam(db, user, input) {
  const r = cleanTeam(input);
  if (!r.ok) return r;
  const email = cleanEmail(user?.email);
  if (!user?.uid || !email) return { ok: false, error: 'Sign in with Google to create a team' };
  const id = newId();
  const { ownerUid, ...settings } = normaliseTeam({ ...r.team });
  try {
    await db.doc(`teams/${id}`).set({ ...settings, ownerUid: user.uid, created: new Date().toISOString() });
    await db.doc(`teams/${id}/private/access`).set({ ownerEmail: email, managers: [email] });
    await rememberTeam(db, user.uid, id, settings);
  } catch {
    return { ok: false, error: 'Couldn’t create the team. Check your connection and try again.' };
  }
  return { ok: true, id };
}

export function rememberTeam(db, uid, id, team) {
  const entry = { name: String(team.name), format: Number(team.format), badge: validBadge(team.badge) ? team.badge : '' };
  return db.doc(`users/${uid}`).merge({ teams: { [id]: entry } });
}

export function watchMyTeams(db, uid, cb) {
  return db.doc(`users/${uid}`).onSnapshot((snap) => {
    const teams = snap.exists ? snap.data().teams ?? {} : {};
    cb(Object.entries(teams)
      .map(([id, t]) => { const n = normaliseTeam(t); return { id, name: n.name || 'Unnamed team', format: n.format, badge: n.badge ?? '' }; })
      .sort((a, b) => a.name.localeCompare(b.name)));
  }, () => cb([]));
}
