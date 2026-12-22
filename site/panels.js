// The autopilot's parts of the page for managers and visitors: what needs you,
// where matches come from, sharing, messages for the group, what's coming up and
// the league table.
import { escapeHtml as esc } from './logic.js';
import { pickerTeams, suggestTeam, currentDivision, tablePlace, whatNeedsYou, groupMessage, resultMessage, versus } from './auto.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NEED_BUTTON = { scorers: 'Add scorers', score: 'Enter the score', short: 'Message the group', replies: 'Message the group' };

// Redraws only when something changed, and keeps the keyboard where it was.
export function draw(el, html) {
  if (el.drawn === html) return;
  const key = el.contains(document.activeElement) ? document.activeElement.dataset.k : '';
  el.innerHTML = html;
  el.drawn = html;
  if (key) el.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus();
}

export function createPanels({ store, $, today, when, linkTo, teamId, lineupFor, upcoming, openResult, showView }) {
  const ui = { source: false, shared: false, sure: false, making: false };
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

  const playersLink = (key) => { const u = new URL(linkTo(teamId)); u.searchParams.set('in', key); return u.href; };
  const viewLink = () => linkTo(teamId);
  // Each league team has a calendar file the robot keeps up to date; Apple devices can follow it.
  const calendarLink = (s) => {
    if (!s.team.league || !currentDivision(s.league, s.team.league, s.team.format)?.live) return '';
    const u = new URL(`cal/${s.team.league.team}.ics`, location.href);
    return apple ? u.href.replace(/^https?:/, 'webcal:') : u.href;
  };

  // ---------- what needs you ----------
  function renderNeeds(s) {
    const auto = Boolean(s.team.league || s.team.weekly);
    const items = s.readOnly ? [] : whatNeedsYou({ fixtures: s.fixtures, players: s.players, team: s.team }, today());
    $('needs').hidden = s.readOnly || !(items.length || (auto && s.players.length));
    draw($('needs'), items.length
      ? items.map((n) => `<div class="need"><span>${esc(n.text)}</span><button type="button" class="primary" data-need="${n.key}" data-id="${esc(n.id)}">${NEED_BUTTON[n.key]}</button></div>`).join('')
      : '<p style="margin:0"><b>Nothing needs you.</b> Matches, replies and the lineup are looking after themselves.</p>');
  }

  // ---------- where matches come from ----------
  function sourceText(s) {
    const { league, weekly } = s.team;
    if (league) return `Matches come from the league (${league.name}).`;
    if (weekly) return `Matches every ${DAYS[weekly.day]}${weekly.time ? ` at ${weekly.time}` : ''}.`;
    return 'You add matches yourself.';
  }

  function renderSetup(s) {
    $('team-source-text').textContent = sourceText(s);
    const { league, weekly, noLeague, format, name } = s.team;
    const show = !s.readOnly && !s.teamMissing && (ui.source || (!league && !weekly && !noLeague));
    $('setup-card').hidden = !show;
    if (!show) return;
    const groups = pickerTeams(s.league, format, today());
    const guess = league ?? suggestTeam(s.league, format, name, today());
    const chosen = league?.team ?? guess?.id ?? '';
    const slot = weekly ?? { day: 0, time: '10:00', venue: '' };
    const weeklyForm = `<form id="weekly-form" class="setup-form">
        <label>We play every<select id="weekly-day">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}"${d === slot.day ? ' selected' : ''}>${DAYS[d]}</option>`).join('')}</select></label>
        <label>Kick-off<input id="weekly-time" type="time" value="${esc(slot.time)}"></label>
        <label>Venue<input id="weekly-venue" maxlength="50" value="${esc(slot.venue)}" placeholder="Where you play"></label>
        <div class="wide"><button class="${groups.length ? '' : 'primary'}" type="submit">Make my matches</button></div></form>`;
    const byHand = '<button id="source-none" class="quiet" type="button">I’ll add matches myself</button>';
    draw($('setup-card'), groups.length
      ? `<h3>${guess && !league ? `Are you ${esc(guess.name)}?` : 'Let the app do the admin'}</h3>
        <p>${guess && !league ? 'If so, your' : 'Pick your team in the league and your'} matches, scores and table fill in by themselves.</p>
        <form id="league-form" class="setup-form">
          <label class="wide">Your league team<select id="league-team"><option value="">Choose your team</option>${groups.map((g) => `<optgroup label="${esc(g.label)}">${g.teams.map((t) => `<option value="${esc(t.id)}"${t.id === chosen ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
          <div class="wide"><button class="primary" type="submit">Fill in my matches</button><p class="err" id="league-error" role="alert"></p></div></form>
        <details class="more"${weekly ? ' open' : ''}><summary>We play somewhere else</summary>${weeklyForm}${byHand}</details>`
      : `<h3>Let the app do the admin</h3><p>Tell it when you play and it makes your matches every week.</p>${weeklyForm}${byHand}`);
  }

  async function setSource(fields) {
    if (await store.saveTeam({ league: null, weekly: null, noLeague: false, ...fields })) ui.source = false;
  }

  // ---------- sharing ----------
  function renderShare(s) {
    $('share-out').hidden = !ui.shared;
    if (!ui.shared) return;
    const manager = !s.readOnly;
    if (manager && s.linkReady && !s.playersKey && !ui.making) {
      ui.making = true;
      store.makePlayersLink().finally(() => { ui.making = false; });
    }
    $('share-players').hidden = !(manager && s.playersKey);
    $('players-soon').hidden = !(manager && !s.linkReady);
    $('players-link').value = s.playersKey ? playersLink(s.playersKey) : '';
    $('share-link').value = viewLink();
    $('new-players-link').textContent = ui.sure ? 'Sure? Everyone will need the new link' : 'Make a new link and stop the old one';
  }

  async function copy(text, note, done) {
    try { await navigator.clipboard.writeText(text); note.textContent = done; } catch { note.textContent = 'Press and hold the text to copy it.'; }
  }

  // ---------- messages for the group ----------
  async function openMessage(s, build) {
    if (!s.readOnly && s.linkReady && !s.playersKey) await store.makePlayersLink();
    $('msg-text').value = build(store.state);
    $('msg-note').textContent = '';
    $('msg-out').hidden = false;
    $('msg-text').style.height = 'auto';
    $('msg-text').style.height = `${$('msg-text').scrollHeight + 4}px`;
    updateWhatsApp();
    $('msg-out').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const updateWhatsApp = () => { $('msg-wa').href = `https://wa.me/?text=${encodeURIComponent($('msg-text').value)}`; };

  const messageAbout = (fx) => (s) => groupMessage({
    team: s.team, fx, players: s.players, lineup: lineupFor(s, fx), link: s.playersKey ? playersLink(s.playersKey) : '', today: today(),
  });
  const messageResult = (fx) => (s) => resultMessage({ team: s.team, fx, players: s.players, place: tablePlace(s.league, s.team.league, s.team.format), link: viewLink() });

  // ---------- coming up, and the league table ----------
  function renderComing(s) {
    const [, ...later] = upcoming(s);
    const off = s.readOnly ? [] : s.fixtures.filter((f) => f.off && f.source === 'weekly' && f.date >= today());
    const calendar = calendarLink(s);
    $('coming').hidden = !(later.length || off.length);
    $('coming-title').textContent = `Coming up (${later.length})`;
    draw($('coming-list'), `${later.map((f) => `<div class="later"><span><b>${esc(versus(f))}</b><span class="muted">${esc(when(f))}</span></span></div>`).join('')}
      ${off.map((f) => `<div class="later"><span><b>No game</b><span class="muted">${esc(when(f, 'short'))}</span></span><button type="button" data-back="${esc(f.id)}">Put it back</button></div>`).join('')}
      ${calendar ? `<p style="margin-top:12px"><a class="go" href="${esc(calendar)}">Add matches to my calendar</a></p>` : ''}`);
  }

  function renderTable(s) {
    const d = currentDivision(s.league, s.team.league, s.team.format);
    $('league-box').hidden = !d?.table.length;
    if (!d?.table.length) return;
    $('league-name').textContent = [d.league, d.season, d.division].filter(Boolean).join(', ');
    $('league-source').href = /^https:\/\/football5s\.spawtz\.com\//.test(d.url) ? d.url : 'https://football5s.spawtz.com/';
    draw($('league-table').tBodies[0], d.table.map((r, i) => `<tr class="${r.t === s.team.league.team ? 'us' : ''}"><td>${i + 1}</td><td>${esc(d.teams[r.t] ?? '')}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gd > 0 ? '+' : ''}${r.gd}</td><td>${r.pts}</td></tr>`).join(''));
  }

  function render(s) {
    renderNeeds(s);
    renderSetup(s);
    renderShare(s);
    renderComing(s);
    renderTable(s);
  }

  // ---------- taps ----------
  async function onClick(el) {
    const s = store.state;
    const fx = s.fixtures.find((f) => f.id === el.dataset.id);
    if (el.dataset.need && fx) {
      if (el.dataset.need === 'scorers' || el.dataset.need === 'score') openResult(fx.id);
      else await openMessage(s, messageAbout(fx));
    } else if (el.id === 'fx-message') {
      const [next] = upcoming(s);
      if (next) await openMessage(s, messageAbout(next));
    } else if (el.matches('.share-result') && fx) {
      showView('match');
      await openMessage(s, messageResult(fx));
    } else if (el.id === 'msg-copy') await copy($('msg-text').value, $('msg-note'), 'Copied. Paste it into your group.');
    else if (el.id === 'msg-close') $('msg-out').hidden = true;
    else if (el.id === 'share-btn') {
      ui.shared = !ui.shared;
      ui.sure = false;
      $('share-msg').textContent = '';
      render(store.state);
    } else if (el.id === 'copy-players') await copy($('players-link').value, $('share-msg'), 'Players’ link copied. Post it in your group.');
    else if (el.id === 'copy-share') await copy($('share-link').value, $('share-msg'), 'View-only link copied.');
    else if (el.id === 'new-players-link') {
      if (ui.sure) { ui.sure = false; if (await store.makePlayersLink()) $('share-msg').textContent = 'New link made. The old one has stopped working.'; } else ui.sure = true;
      render(store.state);
    } else if (el.id === 'edit-source') {
      ui.source = true;
      $('team-form').hidden = true;
      showView('match');
      render(s);
      $('setup-card').scrollIntoView({ block: 'nearest' });
    } else if (el.id === 'source-none') { await setSource({ noLeague: true }); render(store.state); }
    else if (el.id === 'fx-skip') { const [next] = upcoming(s); if (next) await store.setOff(next.id, true); }
    else if (el.dataset.back) await store.setOff(el.dataset.back, false);
    else return false;
    return true;
  }

  async function onSubmit(form) {
    if (form.id === 'league-form') {
      const id = $('league-team').value;
      const team = pickerTeams(store.state.league, store.state.team.format, today()).flatMap((g) => g.teams).find((t) => t.id === id);
      if (!team) { $('league-error').textContent = 'Choose your team first.'; return true; }
      await setSource({ league: { team: team.id, name: team.name } });
    } else if (form.id === 'weekly-form') {
      await setSource({ weekly: { day: Number($('weekly-day').value), time: $('weekly-time').value, venue: $('weekly-venue').value } });
    } else return false;
    render(store.state);
    return true;
  }

  $('msg-text').addEventListener('input', updateWhatsApp);
  return { render, onClick, onSubmit, calendarLink };
}
