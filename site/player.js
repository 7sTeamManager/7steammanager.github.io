// The player's own card, shown to anyone who opens the players' link: say who
// you are once, then tap in, maybe or out. The phone remembers who you are.
import { escapeHtml as esc, POSITIONS, cleanPlayer } from './logic.js';
import { versus } from './auto.js';

const WORDS = { in: 'You’re in.', maybe: 'You’re a maybe.', out: 'You’re out this time.' };
const POSITION_NAMES = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' };

export function createPlayerCard({ store, card, draw, teamId, upcoming, when, calendarLink }) {
  const slot = `me:${teamId}`;
  let me = null;
  let joining = false;
  let status = '';
  try { me = localStorage.getItem(slot); } catch { /* storage blocked: ask each visit */ }
  const remember = (id) => {
    me = id;
    try { if (id) localStorage.setItem(slot, id); else localStorage.removeItem(slot); } catch { /* storage blocked */ }
  };

  const buttons = (fx, value, size = '') => `<div class="reply ${size}" role="group" aria-label="Your reply for ${esc(when(fx, 'short'))}">${['in', 'maybe', 'out']
    .map((v) => `<button type="button" data-k="${v}-${esc(fx.id)}" data-reply="${v}" data-fx="${esc(fx.id)}" aria-pressed="${v === value}">${{ in: 'In', maybe: 'Maybe', out: 'Out' }[v]}</button>`).join('')}</div>`;

  function joinForm(first) {
    return `<h2>${first ? 'Join the squad' : 'Add yourself'}</h2>
      <form id="join-form" class="setup-form" novalidate>
        <label>Your name<input id="join-name" maxlength="40" autocomplete="name" placeholder="First name and surname"></label>
        <label>Position<select id="join-pos">${POSITIONS.map((p) => `<option value="${p}"${p === 'MID' ? ' selected' : ''}>${POSITION_NAMES[p]}</option>`).join('')}</select></label>
        <p class="err wide" id="join-error" role="alert"></p>
        <div class="row wide" style="margin:0"><button class="primary" type="submit">Add me</button>${first ? '' : '<button id="join-cancel" type="button">Back</button>'}</div>
      </form>`;
  }

  function render(s) {
    const show = s.canReply && s.readOnly && s.mode === 'cloud' && !s.teamMissing;
    card.hidden = !show;
    if (!show) return;
    const player = s.players.find((p) => p.id === me);
    if (!player) {
      if (joining || !s.players.length) { draw(card, joinForm(!s.players.length)); return; }
      draw(card, `<h2>Who are you?</h2><p class="muted">Tap your name. This phone will remember it.</p>
        <div class="who">${s.players.map((p) => `<button type="button" data-me="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>
        <button id="join-open" class="quiet" type="button">I’m not on the list</button>`);
      return;
    }
    const [next, ...later] = upcoming(s);
    const reply = (fx) => fx.availability[player.id];
    const first = esc(player.name.split(' ')[0]);
    const said = next && (next.assumed.includes(player.id) ? 'You’re in, because you’re in every week. Tap Out if you can’t make this one.' : WORDS[reply(next)] ?? 'You haven’t replied yet.');
    const calendar = calendarLink(s);
    draw(card, `${next ? `<h2>${first}, are you in?</h2>
        <p class="when">${esc(versus(next))} · ${esc(when(next))}</p>${buttons(next, reply(next))}
        <p role="status" id="me-status">${esc(status || said)}</p>`
      : `<h2>Hi ${first}</h2><p>No match to reply to yet. This page updates by itself when there is one.</p>`}
      <div class="laters">${later.slice(0, 3).map((fx) => `<div class="later"><span><b>${esc(versus(fx))}</b><span class="muted">${esc(when(fx, 'short'))}</span></span>${buttons(fx, reply(fx), 'small')}</div>`).join('')}</div>
      <label class="tick"><input type="checkbox" id="me-regular" data-k="regular"${player.regular ? ' checked' : ''}>I’m in every week unless I say otherwise</label>
      <div class="row">${calendar ? `<a class="go" href="${esc(calendar)}">Add matches to my calendar</a>` : ''}<button id="me-change" class="quiet" type="button">Not ${first}?</button></div>`);
  }

  async function onClick(el) {
    if (!card.contains(el)) return false;
    if (el.dataset.me) { remember(el.dataset.me); status = ''; }
    else if (el.id === 'join-open') joining = true;
    else if (el.id === 'join-cancel') joining = false;
    else if (el.id === 'me-change') { remember(null); status = ''; }
    else if (el.dataset.reply) {
      status = '';
      await store.reply(el.dataset.fx, me, el.dataset.reply);
    } else return false;
    render(store.state);
    return true;
  }

  async function onChange(el) {
    if (el.id !== 'me-regular') return false;
    if (!await store.setRegular(me, el.checked)) { el.checked = !el.checked; }
    render(store.state);
    return true;
  }

  async function onSubmit(form) {
    if (form.id !== 'join-form') return false;
    const name = document.getElementById('join-name').value;
    const r = cleanPlayer({ name, pos: document.getElementById('join-pos').value }, store.state.players);
    const error = document.getElementById('join-error');
    if (!r.ok) { error.textContent = /already/.test(r.error) ? `${r.error}. Go back and tap your name.` : r.error; return true; }
    const id = await store.joinSquad({ name: r.player.name, pos: r.player.pos });
    if (!id) { error.textContent = store.state.note || 'That didn’t save. Try again.'; return true; }
    joining = false;
    remember(id);
    render(store.state);
    return true;
  }

  return { render, onClick, onChange, onSubmit };
}
