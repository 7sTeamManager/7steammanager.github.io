// Reads the league's public pages on football5s.spawtz.com (list, fixtures,
// standings). Pure functions: HTML text in, plain data out.
const SITE = 'https://football5s.spawtz.com';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
});
const text = (html) => decode(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const cell = (row, cls) => row.match(new RegExp(`<td class="${cls}">([\\s\\S]*?)</td>`))?.[1] ?? '';
const teamId = (html) => html.match(/TeamId=(\d+)/i)?.[1] ?? '';

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
function isoDate(s) {
  const m = String(s).match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  const month = m && MONTHS[m[2].toLowerCase()];
  return month ? `${m[3]}-${month}-${m[1].padStart(2, '0')}` : '';
}

const SEASON = /\s*[-–]?\s*\b(?:SZN|Season)\s*(\d+)\b/i;

// The league list page -> every division whose title matches `only`.
export function parseLeagueList(html, only = /Trent Park/i) {
  const out = [];
  for (const [, row] of String(html).matchAll(/<tr class="LRow[^"]*">([\s\S]*?)<\/tr>/g)) {
    const title = text(cell(row, 'LTitle'));
    const link = decode(row.match(/href="([^"]*Fixtures[^"]*)"/i)?.[1] ?? '');
    const ids = ['LeagueId', 'SeasonId', 'DivisionId'].map((k) => link.match(new RegExp(`${k}=(\\d+)`))?.[1]);
    if (!only.test(title) || ids.some((x) => !x)) continue;
    const [name, , division = ''] = title.split(/\s+-\s+/);
    const query = `SportId=0&VenueId=0&LeagueId=${ids[0]}&SeasonId=${ids[1]}&DivisionId=${ids[2]}`;
    const n = name.match(SEASON)?.[1];
    out.push({
      id: ids.join('-'),
      league: name.replace(SEASON, '').trim(),
      season: n ? `Season ${n}` : '',
      division,
      format: Number(name.match(/\b(5|6|7|11)\s*['’]?s\b/i)?.[1]) || 7,
      fixturesUrl: `${SITE}/Leagues/Fixtures.aspx?${query}`,
      standingsUrl: `${SITE}/Leagues/Standings?${query}`,
    });
  }
  return out;
}

// A fixtures or standings page -> its matches, with scores where there are any.
export function parseMatches(html) {
  const out = [];
  for (const [, table] of String(html).matchAll(/<table class="FTable">([\s\S]*?)<\/table>/g)) {
    const date = isoDate(text(table.match(/<tr class="FHeader">([\s\S]*?)<\/tr>/)?.[1] ?? ''));
    if (!date) continue;
    for (const [, row] of table.matchAll(/<tr class="FRow[^"]*">([\s\S]*?)<\/tr>/g)) {
      const homeCell = cell(row, 'FHomeTeam');
      const awayCell = cell(row, 'FAwayTeam');
      const scoreCell = cell(row, 'FScore');
      const id = scoreCell.match(/data-fixture-id="(\d+)"/)?.[1];
      const time = text(cell(row, 'FDate')).match(/^(\d{1,2}):(\d{2})$/);
      const m = {
        id, date, time: time ? `${time[1].padStart(2, '0')}:${time[2]}` : '', pitch: text(cell(row, 'FPlayingArea')),
        h: teamId(homeCell), a: teamId(awayCell), home: text(homeCell), away: text(awayCell),
      };
      if (!id || !m.h || !m.a) continue;
      const hg = scoreCell.match(/data-home-score-for-fixture="\d+">\s*(\d+)\s*</)?.[1];
      const ag = scoreCell.match(/data-away-score-for-fixture="\d+">\s*(\d+)\s*</)?.[1];
      if (hg !== undefined && ag !== undefined) { m.hg = Number(hg); m.ag = Number(ag); }
      if (/postpon|cancel|abandon|void/i.test(text(scoreCell))) m.off = true;
      out.push(m);
    }
  }
  return out;
}

// The standings table, in the league's own order. Columns are found by their headings.
const COLUMNS = { Played: 'p', Won: 'w', Drawn: 'd', Lost: 'l', For: 'f', Against: 'a', Difference: 'gd', Points: 'pts' };
export function parseTable(html) {
  const table = String(html).match(/<table class="STTable[^"]*">([\s\S]*?)<\/table>/)?.[1] ?? '';
  const cells = (row) => row.split(/<td\b[^>]*>/).slice(1);
  const head = cells(table.match(/<tr class="STHeaderRow">([\s\S]*?)<\/tr>/)?.[1] ?? '').map((c) => COLUMNS[c.match(/title="([^"]*)"/)?.[1]]);
  return [...table.matchAll(/<tr class="[^"]*\bSTRow\d+[^"]*"[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => {
    const tds = cells(row);
    const team = tds.find((c) => /TeamId=/i.test(c)) ?? '';
    const out = { t: teamId(team), name: text(team), p: 0, w: 0, d: 0, l: 0, f: 0, a: 0, gd: 0, pts: 0 };
    head.forEach((key, i) => {
      if (key) out[key] = Number.parseInt(text((tds[i] ?? '').split('<div')[0]), 10) || 0; // the <div> is a tooltip
    });
    return out;
  }).filter((r) => r.t);
}

// A London wall-clock time as a Date (GMT in winter, BST in summer).
export function londonToUtc(date, time) {
  const guess = new Date(`${date}T${time || '00:00'}:00Z`);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(guess);
  const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const ahead = (mins(shown) - mins(time || '00:00') + 1440) % 1440;
  return new Date(guess.getTime() - ahead * 60000);
}
