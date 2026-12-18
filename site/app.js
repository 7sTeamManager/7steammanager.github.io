import {
  POSITIONS, escapeHtml as esc, cleanPlayer, cleanResult, nextAvailability,
  availabilitySummary, suggestLineup, nextFixture, splitTeams, teamRecord, playerStats,
  FORMATS, formationRows, formationFor, addManager, removeManager, teamInitials,
} from './logic.js';
import { makeBadge } from './badge.js';
import { createStore } from './store.js';
import { rememberTeam } from './teams.js';
import { startHome } from './home.js';
import { FIREBASE_HOSTS } from './firebase-config.js';
import { connectFirebase } from './firebase-connect.js';
import { authErrorMessage } from './firebase-db.js';

{
  const $ = (id) => document.getElementById(id);
  const VIEWS = ['match', 'squad', 'results', 'teams'];
  const STATE_LABEL = { in: 'In', maybe: 'Maybe', out: 'Out' };
  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => isoDate(new Date());
  const nextSunday = () => { const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7)); return isoDate(d); };
  const fmtDate = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    return y ? new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  };
  const shortName = (name) => {
    const parts = String(name).trim().split(' ');
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : String(name);
  };
  const posOrder = (a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || a.name.localeCompare(b.name);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // UI-only state (not saved).
  const ui = { fixtureForm: null, resultFor: null, picks: null, teams: null, confirm: null, user: null, remembered: false };
  const WORD = { 5: 'five', 7: 'seven', 11: 'eleven' };
  let ready = false;
  let confirmTimer = null;

  // Where the data lives: Firebase team pages on the GitHub Pages site, the
  // artifact database on claude.ai, this browser anywhere else.
  const params = new URLSearchParams(location.search);

  // Installable app: offline start on the live site, and the app icon opens the last team viewed.
  if ('serviceWorker' in navigator && FIREBASE_HOSTS.includes(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  let installPrompt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('install-btn').hidden = false; });
  $('install-btn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    $('install-btn').hidden = true;
  });
  {
    const team = (params.get('team') ?? '').replace(/[^A-Za-z0-9_-]/g, '');
    try { if (team) localStorage.setItem('lastTeam', team); } catch { /* storage blocked */ }
    if (params.get('app') === '1' && !team) {
      let last = null;
      try { last = localStorage.getItem('lastTeam'); } catch { /* storage blocked */ }
      if (last) {
        const u = new URL(location.href);
        u.searchParams.delete('app');
        u.searchParams.set('team', last);
        location.replace(u.href);
      }
    }
  }
  const useFirebase = FIREBASE_HOSTS.includes(location.hostname) || params.get('backend') === 'firebase';
  const teamId = (params.get('team') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  let fb = null;
  if (useFirebase) {
    try { fb = await connectFirebase(); } catch (e) { console.warn('Firebase did not load', e); }
  }
  const home = Boolean(fb) && !teamId;
  const T = `teams/${teamId}`;
  const store = home ? null : createStore(() => render(), fb ? {
    getClaude: () => ({ use: async (n) => (n === 'db' ? fb.db : null) }),
    waitMs: 1,
    paths: { players: `${T}/players`, fixtures: `${T}/fixtures`, team: T },
    privatePaths: { access: `${T}/private/access`, ratings: `${T}/private/ratings` },
  } : {});
  const S = () => store.state;
  const byId = (id) => S().players.find((p) => p.id === id);
  const linkTo = (id) => {
    const u = new URL(location.href);
    u.hash = '';
    u.searchParams.delete('app');
    if (id) u.searchParams.set('team', id); else u.searchParams.delete('team');
    return u.href;
  };

  if (home) {
    document.body.classList.add('home');
    startHome(fb, { linkTo });
  } else if (fb) {
    for (const id of ['coach-btn', 'share-btn', 'home-link']) $(id).hidden = false;
    $('home-link').href = linkTo('');
    $('missing-home').href = linkTo('');
    fb.onUser((user) => {
      ui.user = user;
      $('coach-btn').textContent = user ? 'Sign out' : 'Manager sign in';
      store.setUser(user);
    });
  }

  // ---------- views ----------
  function showView(name) {
    if (!VIEWS.includes(name)) name = 'match';
    for (const v of VIEWS) $(`view-${v}`).hidden = v !== name;
    for (const a of document.querySelectorAll('nav a')) {
      if (a.getAttribute('href') === `#${name}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }
  addEventListener('hashchange', () => showView(location.hash.slice(1)));
  showView(location.hash.slice(1));

  function render() {
    const s = S();
    if (s.mode === 'loading') return;
    const missing = Boolean(fb) && s.teamMissing;
    document.body.classList.toggle('missing', missing);
    $('view-missing').hidden = !missing;
    $('team-name').textContent = missing ? 'Team not found' : s.team.name || `Your ${s.team.format}s side`;
    $('team-sub').textContent = missing ? '' : `${s.team.format}-a-side · ${s.team.formation}`;
    const crest = s.team.badge ? `<img src="${esc(s.team.badge)}" alt="">` : esc(teamInitials(s.team.name) || `${s.team.format}s`);
    if ($('crest').dataset.key !== crest) { $('crest').innerHTML = crest; $('crest').dataset.key = crest; }
    $('team-badge-remove').hidden = !s.team.badge;
    // Keep this manager's "My teams" entry in step with the team's name, format and badge.
    const rememberKey = `${s.team.name}|${s.team.format}|${s.team.badge ?? ''}`;
    if (fb && store.isManager() && s.team.name && ui.remembered !== rememberKey) {
      ui.remembered = rememberKey;
      rememberTeam(fb.db, s.user.uid, teamId, s.team).catch(() => { ui.remembered = false; });
    }
    renderManagers(s);
    $('note').textContent = s.note;
    $('note').hidden = !s.note;
    $('sample-note').hidden = ![...s.players, ...s.fixtures].some((x) => x.sample);
    renderMatch(s);
    renderSquad(s);
    renderResults(s);
    renderTeams(s);
    lockIfReadOnly(s.readOnly);
    if (!ready) {
      ready = true;
      const flag = document.createElement('i');
      flag.id = 'app-ready';
      flag.hidden = true;
      document.body.append(flag);
    }
  }

  // ---------- match ----------
  // Pitch spots for a formation: keeper at the bottom, back line next, front line at the top.
  function spotsFor(formation) {
    const rows = formationRows(formation);
    const lines = rows.length - 1;
    const spots = [];
    rows.forEach((r, i) => {
      const y = i === 0 ? 352 : lines === 1 ? 200 : Math.round(292 - ((i - 1) * 206) / (lines - 1));
      const gap = r.count > 1 ? Math.min(80, 240 / (r.count - 1)) : 0;
      for (let j = 0; j < r.count; j++) spots.push([Math.round(150 + (j - (r.count - 1) / 2) * gap), y]);
    });
    return spots;
  }
  const PITCH_LINES = `${Array.from({ length: 8 }, (_, i) => (i % 2 ? `<rect x="10" y="${10 + i * 47.5}" width="280" height="47.5" fill="#fff" opacity=".07"/>` : '')).join('')}
    <g fill="none" stroke="#fff" stroke-width="2" opacity=".85">
      <rect x="10" y="10" width="280" height="380" rx="2"/><line x1="10" y1="200" x2="290" y2="200"/>
      <rect x="80" y="330" width="140" height="60"/><rect x="80" y="10" width="140" height="60"/>
      <rect x="122" y="390" width="56" height="6"/><rect x="122" y="4" width="56" height="6"/>
    </g><circle cx="150" cy="200" r="3" fill="#fff"/>`;

  function drawPitch(lineup, team) {
    const spots = spotsFor(team.formation);
    const slots = lineup.slots.map((slot, i) => {
      const [x, y] = spots[i] ?? [150, 200];
      const p = slot.id && byId(slot.id);
      const cls = !p ? 'empty' : slot.offPos ? 'off' : 'ok';
      const label = p ? shortName(p.name) : 'Open';
      return `<g class="slot ${cls}" transform="translate(${x} ${y})"><circle r="18" fill="#fff"/><text class="pos" y="4">${slot.pos}</text><text class="lbl" y="34">${esc(label)}</text></g>`;
    }).join('');
    $('pitch').innerHTML = PITCH_LINES + slots;
    const named = lineup.slots.map((sl) => `${sl.pos} ${sl.id ? byId(sl.id)?.name ?? 'open' : 'open'}`).join(', ');
    $('pitch').setAttribute('aria-label', `Suggested lineup, ${team.formation}: ${named}`);
    const names = (ids) => ids.map((id) => byId(id)).filter(Boolean).map((p) => shortName(p.name)).join(', ');
    const subs = names(lineup.subs ?? []);
    const extra = names(lineup.reserves ?? []);
    $('subs').textContent = `Bench (${(lineup.subs ?? []).length} of ${team.bench}): ${subs || 'nobody yet'}${extra ? `. Also available: ${extra}` : ''}`;
  }

  function fillFixtureForm(fx) {
    $('fx-id').value = fx?.id ?? '';
    $('fx-opponent').value = fx?.opponent ?? '';
    $('fx-date').value = fx?.date ?? nextSunday();
    $('fx-time').value = fx?.time ?? '10:00';
    $('fx-venue').value = fx?.venue ?? 'Trent Park';
    $('fx-error').textContent = '';
  }

  function renderMatch(s) {
    const fx = nextFixture(s.fixtures, today());
    const av = fx?.availability ?? {};
    const card = $('fixture-card');
    const confirmFx = ui.confirm === `fx:${fx?.id}`;
    card.innerHTML = fx
      ? `<p class="kicker">Next match</p><p class="opp">vs ${esc(fx.opponent)}</p>
         <p class="when">${esc(fmtDate(fx.date))}${fx.time ? ` · ${esc(fx.time)}` : ''}${fx.venue ? ` · ${esc(fx.venue)}` : ''}</p>
         <div class="row"><button id="fx-result" class="primary" type="button">Enter the score</button>
         <button id="fx-edit" type="button">Edit</button>
         <button id="fx-delete" class="${confirmFx ? 'danger' : ''}" type="button">${confirmFx ? 'Sure? Tap again' : 'Remove'}</button>
         <button id="fx-add" type="button">Add another match</button></div>`
      : s.readOnly
        ? `<p class="kicker">No match coming up</p><p class="opp">Next match to be confirmed</p>
         <p class="muted">The manager hasn't added the next fixture yet.</p>`
        : `<p class="kicker">No match coming up</p><p class="opp">Add your next match</p>
         <p class="muted">Then tap who's in and the pitch fills with a starting ${WORD[s.team.format]}.</p>`;

    const form = $('fixture-form');
    const wantForm = ui.fixtureForm !== null || !fx;
    if (wantForm && form.hidden) fillFixtureForm(ui.fixtureForm && ui.fixtureForm !== 'new' ? s.fixtures.find((f) => f.id === ui.fixtureForm) : null);
    form.hidden = !wantForm;
    $('fx-cancel').hidden = !fx;

    $('avail-box').hidden = !fx || !s.players.length;
    const sum = availabilitySummary(s.players, av, s.team.format);
    const total = s.players.length || 1;
    $('avail-bar').innerHTML = `<span class="i" style="width:${(sum.in.length / total) * 100}%"></span><span class="m" style="width:${(sum.maybe.length / total) * 100}%"></span>`;
    const saved = s.readOnly && fx?.lineup?.slots.length === s.team.format ? fx.lineup : null;
    const lineup = saved ?? suggestLineup(s.players, fx ? av : {}, formationFor(s.team.format, s.team.formation), s.team.bench);
    const word = WORD[s.team.format];
    const need = sum.short ? `${sum.short} more needed for a full ${word}` : `Full ${word}${lineup.subs.length ? ` plus ${lineup.subs.length} on the bench` : ''}`;
    $('headcount').textContent = `${sum.in.length} in · ${sum.maybe.length} maybe · ${sum.out.length} out${sum.unknown.length ? ` · ${sum.unknown.length} not replied` : ''}. ${need}.`;

    const list = $('avail-list');
    const players = [...s.players].sort(posOrder);
    const same = list.children.length === players.length && players.every((p, i) => list.children[i].dataset.id === p.id);
    if (!same) {
      list.innerHTML = players.map((p) => `<button class="avail" type="button" data-id="${esc(p.id)}"><span>${esc(p.name)}<small>${p.pos}</small></span><b></b></button>`).join('');
    }
    players.forEach((p, i) => {
      const btn = list.children[i];
      const st = av[p.id] ?? 'none';
      btn.dataset.state = st;
      btn.querySelector('b').textContent = STATE_LABEL[st] ?? 'Not replied';
      btn.setAttribute('aria-label', `${p.name}, ${STATE_LABEL[st] ?? 'not replied'}. Tap to change.`);
    });
    drawPitch(lineup, s.team);
  }

  // ---------- squad ----------
  function renderSquad(s) {
    const stats = new Map(playerStats(s.players, s.fixtures).map((r) => [r.id, r]));
    const rows = [...s.players].sort(posOrder);
    $('squad-table').querySelector('tbody').innerHTML = rows.length
      ? rows.map((p) => {
        const st = stats.get(p.id);
        const sure = ui.confirm === `pl:${p.id}`;
        return `<tr data-id="${esc(p.id)}"><td><b>${esc(p.name)}</b></td><td><span class="tag">${p.pos}</span></td>
          <td class="coach-only"><span class="dots" role="img" aria-label="Ability ${p.rating} of 5">${'●'.repeat(p.rating)}${'○'.repeat(5 - p.rating)}</span></td>
          <td class="n">${st.apps}</td><td class="n">${st.goals}</td><td class="n">${st.assists}</td>
          <td><div class="row"><button class="edit" type="button" data-id="${esc(p.id)}">Edit</button>
          <button class="remove${sure ? ' danger' : ''}" type="button" data-id="${esc(p.id)}">${sure ? 'Sure?' : 'Remove'}</button></div></td></tr>`;
      }).join('')
      : '<tr><td colspan="7" class="muted">No players yet. Add your squad above.</td></tr>';
    const counts = POSITIONS.map((pos) => `${s.players.filter((p) => p.pos === pos).length} ${pos}`).join(' · ');
    $('pos-counts').textContent = `${plural(s.players.length, 'player')} · ${counts}`;
  }

  function resetPlayerForm() {
    $('pl-id').value = '';
    $('pl-name').value = '';
    $('pl-pos').value = 'MID';
    $('pl-rating').value = '3';
    $('pl-error').textContent = '';
    $('pl-save').textContent = 'Add player';
    $('pl-cancel').hidden = true;
  }

  // ---------- results ----------
  function renderResults(s) {
    const rec = teamRecord(s.fixtures);
    $('record-played').textContent = rec.played;
    $('record-wdl').textContent = `${rec.won}-${rec.drawn}-${rec.lost}`;
    $('record-goals').textContent = `${rec.gf}–${rec.ga}`;
    $('record-gd').textContent = rec.gd > 0 ? `+${rec.gd}` : rec.gd;
    $('record-points').textContent = rec.points;
    $('form').innerHTML = rec.form.length
      ? `<span class="muted" style="font-size:14px;font-weight:600;margin-right:4px">Last ${rec.form.length}</span>${rec.form.map((r) => `<span class="chip ${r}" title="${{ W: 'Win', D: 'Draw', L: 'Loss' }[r]}">${r}</span>`).join('')}`
      : '';

    const t = today();
    const waiting = s.fixtures.filter((f) => !f.result && f.date < t).sort((a, b) => a.date.localeCompare(b.date));
    $('awaiting').innerHTML = waiting.map((f) => `<div class="wait"><span><b>vs ${esc(f.opponent)}</b> · ${esc(fmtDate(f.date))} · waiting for a score</span>
      <button class="enter-result primary" type="button" data-id="${esc(f.id)}">Enter score</button></div>`).join('');

    const stats = playerStats(s.players, s.fixtures).filter((r) => r.goals || r.assists).slice(0, 8);
    const max = Math.max(1, ...stats.map((r) => r.goals));
    $('scorers').innerHTML = stats.length
      ? stats.map((r) => `<div class="bar"><span>${esc(r.name)}<small>${plural(r.assists, 'assist')}</small></span>
          <span class="track"><span class="fill" style="width:${(r.goals / max) * 100}%;display:block"></span></span><span class="num">${r.goals}</span></div>`).join('')
      : '<p class="muted">Goals show here once you enter a score.</p>';

    const played = s.fixtures.filter((f) => f.result).sort((a, b) => b.date.localeCompare(a.date));
    $('results-list').innerHTML = played.length
      ? played.map((f) => {
        const { gf, ga, scorers = {} } = f.result;
        const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
        const who = Object.entries(scorers).map(([id, n]) => byId(id) && `${shortName(byId(id).name)}${n > 1 ? ` ${n}` : ''}`).filter(Boolean).join(', ');
        return `<div class="res"><span class="chip ${res}">${res}</span><span><b>vs ${esc(f.opponent)}</b><br><span class="muted">${esc(fmtDate(f.date))}</span></span>
          <span class="score">${gf}–${ga}</span>
          <span class="meta">${who ? `Goals: ${esc(who)}` : 'No scorers entered'} · <button class="edit-result" type="button" data-id="${esc(f.id)}" style="min-height:36px;padding:0 10px">Edit score</button></span></div>`;
      }).join('')
      : '<p class="muted">No results yet.</p>';

    if (ui.resultFor && !s.fixtures.some((f) => f.id === ui.resultFor)) closeResult();
  }

  function openResult(fid) {
    const s = S();
    const fx = s.fixtures.find((f) => f.id === fid);
    if (!fx) return;
    ui.resultFor = fid;
    const r = fx.result ?? { gf: '', ga: '', scorers: {}, assists: {} };
    const inIds = Object.entries(fx.availability ?? {}).filter(([, v]) => v === 'in').map(([id]) => id);
    const ids = new Set([...inIds, ...Object.keys(r.scorers ?? {}), ...Object.keys(r.assists ?? {})]);
    const people = (ids.size ? s.players.filter((p) => ids.has(p.id)) : s.players).sort(posOrder);
    $('result-panel').innerHTML = `<form id="result-form">
      <h3>Score vs ${esc(fx.opponent)} <span class="muted" style="font:500 15px Barlow,sans-serif">${esc(fmtDate(fx.date))}</span></h3>
      <div class="score-in" style="margin-top:10px"><label>Us<input id="rs-gf" type="number" inputmode="numeric" min="0" max="99" value="${esc(r.gf)}"></label>
      <label>Them<input id="rs-ga" type="number" inputmode="numeric" min="0" max="99" value="${esc(r.ga)}"></label></div>
      <table id="rs-players"><thead><tr><th>Player</th><th>Goals</th><th>Assists</th></tr></thead><tbody>
      ${people.map((p) => `<tr><td>${esc(p.name)}</td>
        <td><input class="rs-goals" data-id="${esc(p.id)}" type="number" inputmode="numeric" min="0" max="99" aria-label="Goals by ${esc(p.name)}" value="${r.scorers?.[p.id] ?? ''}"></td>
        <td><input class="rs-assists" data-id="${esc(p.id)}" type="number" inputmode="numeric" min="0" max="99" aria-label="Assists by ${esc(p.name)}" value="${r.assists?.[p.id] ?? ''}"></td></tr>`).join('')}
      </tbody></table>
      <p class="err" id="rs-error" role="alert"></p>
      <div class="row"><button id="rs-save" class="primary" type="submit">Save score</button><button id="rs-cancel" type="button">Cancel</button></div>
    </form>`;
    $('rs-gf').focus();
  }

  function closeResult() {
    ui.resultFor = null;
    $('result-panel').innerHTML = '';
  }

  async function saveResult() {
    const counts = (cls) => Object.fromEntries([...document.querySelectorAll(`#result-form .${cls}`)].map((i) => [i.dataset.id, i.value]));
    const r = cleanResult({ gf: $('rs-gf').value, ga: $('rs-ga').value, scorers: counts('rs-goals'), assists: counts('rs-assists') });
    if (!r.ok) { $('rs-error').textContent = r.error; return; }
    const fx = S().fixtures.find((f) => f.id === ui.resultFor);
    if (!fx) return closeResult();
    const { id, ...body } = fx;
    if (await store.saveFixture(id, { ...body, result: r.result })) closeResult();
    render();
  }

  // ---------- teams ----------
  function defaultPicks(s) {
    const fx = nextFixture(s.fixtures, today());
    const inIds = availabilitySummary(s.players, fx?.availability ?? {}).in;
    return new Set(inIds.length ? inIds : s.players.map((p) => p.id));
  }

  function renderTeams(s) {
    if (!ui.picks && s.players.length) ui.picks = defaultPicks(s);
    if (!ui.picks) return;
    const known = new Set(s.players.map((p) => p.id));
    for (const id of ui.picks) if (!known.has(id)) ui.picks.delete(id);
    $('teams-pick').innerHTML = [...s.players].sort(posOrder).map((p) => `<label><input type="checkbox" class="pick" data-id="${esc(p.id)}"${ui.picks.has(p.id) ? ' checked' : ''}>${esc(p.name)} <span class="muted" style="font-size:13px">${p.pos}</span></label>`).join('')
      || '<p class="muted">Add players on the Squad tab first.</p>';
    $('split').disabled = ui.picks.size < 2;
    const t = ui.teams;
    $('sides').hidden = !t;
    if (!t) return;
    t.a = t.a.filter((id) => known.has(id));
    t.b = t.b.filter((id) => known.has(id));
    const side = (ids) => ids.map((id) => byId(id)).map((p) => `<button class="move" type="button" data-id="${esc(p.id)}"><span>${esc(p.name)}</span><small>${p.pos}${s.readOnly ? '' : ` · ${p.rating}`}</small></button>`).join('');
    const total = (ids) => ids.reduce((n, id) => n + (byId(id)?.rating ?? 0), 0);
    $('team-a').innerHTML = side(t.a);
    $('team-b').innerHTML = side(t.b);
    const strength = (ids) => (s.readOnly ? '' : ` · strength ${total(ids)}`);
    $('total-a').textContent = `${plural(t.a.length, 'player')}${strength(t.a)}`;
    $('total-b').textContent = `${plural(t.b.length, 'player')}${strength(t.b)}`;
  }

  // ---------- managers (team pages) ----------
  function renderManagers(s) {
    const show = Boolean(fb) && store.isManager() && Boolean(s.access);
    $('managers-box').hidden = !show;
    if (!show) return;
    const owner = s.access.ownerEmail;
    $('managers-list').innerHTML = s.access.managers.map((m) => `<li><span>${esc(m)}${m === s.user.email ? ' (you)' : ''}</span>${m === owner
      ? '<small class="muted">Created the team</small>'
      : `<button class="mgr-remove" type="button" data-email="${esc(m)}">Remove</button>`}</li>`).join('');
  }

  // ---------- team settings ----------
  function fillFormations(format, current) {
    const list = FORMATS[format].formations;
    $('team-formation').innerHTML = list.map((f) => `<option value="${f}">${f}</option>`).join('');
    $('team-formation').value = list.includes(current) ? current : FORMATS[format].default;
  }

  // ---------- read-only ----------
  function lockIfReadOnly(ro) {
    document.body.classList.toggle('ro', ro);
    for (const el of document.querySelectorAll('#player-form *, #fixture-form *, #team-form *, #edit-team, button.avail, button.edit, button.remove, #fx-result, #fx-edit, #fx-delete, #fx-add, .enter-result, .edit-result')) el.disabled = ro;
  }

  function armConfirm(key) {
    ui.confirm = key;
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => { ui.confirm = null; render(); }, 4000);
    render();
  }

  // ---------- events ----------
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button, a');
    if (!el) return;
    if (!store) return;
    const id = el.dataset.id;
    const s = S();
    if (el.matches('nav a')) { showView(el.getAttribute('href').slice(1)); return; }
    if (el.id === 'share-btn') {
      const link = linkTo(teamId);
      $('share-out').hidden = false;
      $('share-link').value = link;
      try { await navigator.clipboard.writeText(link); $('share-msg').textContent = 'Link copied. Send it to your players.'; } catch { $('share-msg').textContent = 'Copy this link and send it to your players:'; }
      return;
    }
    if (el.id === 'coach-btn' && fb) {
      try {
        if (ui.user) await fb.signOut(); else await fb.signIn();
      } catch (err) {
        const msg = authErrorMessage(err);
        if (msg) { $('note').hidden = false; $('note').textContent = msg; }
      }
      return;
    }
    if (el.matches('button.avail')) {
      const fx = nextFixture(s.fixtures, today());
      if (fx) {
        const value = nextAvailability(fx.availability?.[id]);
        const lineup = suggestLineup(s.players, { ...(fx.availability ?? {}), [id]: value }, formationFor(s.team.format, s.team.formation), s.team.bench);
        await store.setAvailability(fx.id, id, value, { lineup });
      }
    } else if (el.id === 'fx-result') {
      const fx = nextFixture(s.fixtures, today());
      if (fx) { location.hash = '#results'; showView('results'); openResult(fx.id); }
    } else if (el.id === 'fx-edit') {
      ui.fixtureForm = nextFixture(s.fixtures, today())?.id ?? 'new';
      $('fixture-form').hidden = true;
      render();
      $('fx-opponent').focus();
    } else if (el.id === 'fx-add') {
      ui.fixtureForm = 'new';
      $('fixture-form').hidden = true;
      render();
      $('fx-opponent').focus();
    } else if (el.id === 'fx-cancel') {
      ui.fixtureForm = null;
      render();
    } else if (el.id === 'fx-delete') {
      const fx = nextFixture(s.fixtures, today());
      if (!fx) return;
      if (ui.confirm === `fx:${fx.id}`) { ui.confirm = null; await store.deleteFixture(fx.id); render(); } else armConfirm(`fx:${fx.id}`);
    } else if (el.matches('button.edit')) {
      const p = byId(id);
      if (!p) return;
      $('pl-id').value = p.id;
      $('pl-name').value = p.name;
      $('pl-pos').value = p.pos;
      $('pl-rating').value = String(p.rating);
      $('pl-save').textContent = 'Save changes';
      $('pl-cancel').hidden = false;
      $('pl-error').textContent = '';
      $('player-form').scrollIntoView({ block: 'nearest' });
      $('pl-name').focus();
    } else if (el.matches('button.remove')) {
      if (ui.confirm === `pl:${id}`) {
        ui.confirm = null;
        await store.deletePlayer(id);
        if ($('pl-id').value === id) resetPlayerForm();
        render();
      } else armConfirm(`pl:${id}`);
    } else if (el.id === 'pl-cancel') {
      resetPlayerForm();
    } else if (el.matches('.enter-result, .edit-result')) {
      openResult(id);
      $('result-panel').scrollIntoView({ block: 'nearest' });
    } else if (el.id === 'rs-cancel') {
      closeResult();
    } else if (el.id === 'edit-team') {
      $('team-form').hidden = false;
      $('team-name-input').value = s.team.name;
      $('team-format').value = String(s.team.format);
      fillFormations(s.team.format, s.team.formation);
      $('team-bench').value = String(s.team.bench);
      $('team-name-input').focus();
    } else if (el.id === 'team-badge-remove') {
      await store.saveTeam({ badge: '' });
      render();
    } else if (el.matches('button.mgr-remove')) {
      const r = removeManager(s.access, el.dataset.email);
      if (!r.ok) { $('mgr-error').textContent = r.error; return; }
      await store.saveAccess(r.access);
    } else if (el.id === 'team-cancel') {
      $('team-form').hidden = true;
    } else if (el.id === 'pick-in' || el.id === 'pick-all' || el.id === 'pick-none') {
      ui.picks = el.id === 'pick-in' ? defaultPicks(s) : new Set(el.id === 'pick-all' ? s.players.map((p) => p.id) : []);
      render();
    } else if (el.id === 'split') {
      ui.teams = splitTeams(s.players, [...ui.picks]);
      render();
    } else if (el.matches('button.move') && ui.teams) {
      const from = ui.teams.a.includes(id) ? 'a' : 'b';
      const to = from === 'a' ? 'b' : 'a';
      ui.teams[from] = ui.teams[from].filter((x) => x !== id);
      ui.teams[to].push(id);
      render();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'team-format') { fillFormations(Number(e.target.value), $('team-formation').value); return; }
    if (!store || !e.target.matches('input.pick')) return;
    if (e.target.checked) ui.picks.add(e.target.dataset.id); else ui.picks.delete(e.target.dataset.id);
    $('split').disabled = ui.picks.size < 2;
  });

  $('player-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editing = $('pl-id').value || null;
    const r = cleanPlayer({ name: $('pl-name').value, pos: $('pl-pos').value, rating: $('pl-rating').value }, S().players, editing);
    if (!r.ok) { $('pl-error').textContent = r.error; return; }
    if (await store.savePlayer(editing, r.player)) { resetPlayerForm(); $('pl-name').focus(); }
    render();
  });

  $('fixture-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const opponent = $('fx-opponent').value.trim().replace(/\s+/g, ' ').slice(0, 50);
    const date = $('fx-date').value;
    if (!opponent || !date) { $('fx-error').textContent = 'Add the opponent and the date.'; return; }
    const id = $('fx-id').value || null;
    const old = id ? S().fixtures.find((f) => f.id === id) : null;
    const body = {
      date, time: $('fx-time').value, opponent, venue: $('fx-venue').value.trim().slice(0, 50) || 'Trent Park',
      availability: old?.availability ?? {}, result: old?.result ?? null,
    };
    if (await store.saveFixture(id, body)) { ui.fixtureForm = null; $('fixture-form').hidden = true; }
    render();
  });

  $('team-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fields = {
      name: $('team-name-input').value, format: $('team-format').value, formation: $('team-formation').value, bench: $('team-bench').value,
    };
    const file = $('team-badge-file').files?.[0];
    $('team-msg').textContent = '';
    if (file) {
      try { fields.badge = await makeBadge(file); } catch (err) { $('team-msg').textContent = err.message; return; }
    }
    if (await store.saveTeam(fields)) {
      $('team-form').hidden = true;
      $('team-badge-file').value = '';
    }
    render();
  });

  $('mgr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = addManager(S().access, $('mgr-email').value);
    if (!r.ok) { $('mgr-error').textContent = r.error; return; }
    $('mgr-error').textContent = '';
    if (await store.saveAccess(r.access)) $('mgr-email').value = '';
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'result-form') return;
    e.preventDefault();
    saveResult();
  });

  addEventListener('claude:export', (e) => {
    const stats = new Map(playerStats(S().players, S().fixtures).map((r) => [r.id, r]));
    e.detail?.setRows?.('#squad-table', [...S().players].sort(posOrder).map((p) => ({
      Name: p.name, Position: p.pos, Ability: String(p.rating), Apps: String(stats.get(p.id).apps), Goals: String(stats.get(p.id).goals), Assists: String(stats.get(p.id).assists),
    })));
  });
}
