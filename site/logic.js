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
