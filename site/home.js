// The home page on the team-pages site: sign in, My teams, create a team.
import { escapeHtml as esc, teamInitials } from './logic.js';
import { createTeam, watchMyTeams } from './teams.js';

export function startHome(fb, { linkTo }) {
  const $ = (id) => document.getElementById(id);
  let user = null;
  let unwatch = null;
  $('view-home').hidden = false;
  $('team-name').textContent = 'Team manager';
  $('team-sub').textContent = 'Free team pages for 5, 7 and 11-a-side';
  $('coach-btn').hidden = false;

  const drawTeams = (teams) => {
    $('my-teams').innerHTML = teams.length
      ? teams.map((t) => `<li><span class="crest sm" aria-hidden="true">${t.badge ? `<img src="${esc(t.badge)}" alt="">` : esc(teamInitials(t.name))}</span><a href="${esc(linkTo(t.id))}">${esc(t.name)}</a><small>${t.format}-a-side</small></li>`).join('')
      : '<li class="muted">No teams yet. Create your first one below.</li>';
  };

  const signInOut = async () => {
    $('home-error').textContent = '';
    try {
      if (user) await fb.signOut(); else await fb.signIn();
    } catch (err) {
      if (!/popup-closed|cancelled-popup/.test(err?.code ?? '')) {
        $('home-error').textContent = 'Sign-in didn’t work. If a pop-up was blocked, allow pop-ups for this site and try again.';
      }
    }
  };
  $('coach-btn').addEventListener('click', signInOut);
  $('home-signin').addEventListener('click', signInOut);

  fb.onUser((u) => {
    user = u;
    $('coach-btn').textContent = u ? 'Sign out' : 'Sign in';
    $('home-out').hidden = Boolean(u);
    $('home-in').hidden = !u;
    unwatch?.();
    unwatch = u ? watchMyTeams(fb.db, u.uid, drawTeams) : null;
    if (!document.getElementById('app-ready')) {
      const flag = document.createElement('i');
      flag.id = 'app-ready';
      flag.hidden = true;
      document.body.append(flag);
    }
  });

  $('create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('create-team').disabled = true;
    const r = await createTeam(fb.db, user, { name: $('new-team-name').value, format: $('new-team-format').value });
    $('create-team').disabled = false;
    if (!r.ok) { $('create-error').textContent = r.error; return; }
    location.href = linkTo(r.id);
  });
}
