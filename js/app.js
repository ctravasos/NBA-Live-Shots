import * as F from './feed.js';
const { esc } = F;

const API = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const POLL = { in: 4000, pre: 30000, post: 60000 }, BOARD_POLL = 15000, BANNER_MS = 120000;
const TABS = ['Live', 'Players', 'Firsts', 'Corrections'];
const $ = id => document.getElementById(id);

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`nls:${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`nls:${k}`, JSON.stringify(v)); } catch { /* storage full or blocked: carry on without it */ } },
};

const S = {
  games: [], id: '', game: null, tab: 'Live', span: 'Game', firstSpan: 'Game', tfPeriod: 0, date: '',
  stars: new Set(store.get('stars', [])), track: null, seen: null, fresh: new Set(), okAt: 0, error: '', partial: false, dismissed: 0,
};

/* ---------- Loading ---------- */

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`ESPN returned ${r.status}`);
  return r.json();
}

let boardTimer, gameTimer, boardRun = 0, gameRun = 0, fails = 0;

async function loadBoard() {
  clearTimeout(boardTimer);
  const run = ++boardRun;
  try {
    const games = F.parseScoreboard(await getJson(`${API}/scoreboard${S.date ? `?dates=${S.date.replaceAll('-', '')}` : ''}`));
    if (run !== boardRun) return;
    const rank = { in: 0, pre: 1, post: 2 };
    S.games = games.sort((a, b) => rank[a.state] - rank[b.state] || a.date.localeCompare(b.date));
    drawGames();
    if (!S.id) S.games.length ? openGame(S.games[0].id) : ($('view').innerHTML = '<p class="muted">No games on this date.</p>');
  } catch (e) {
    if (run !== boardRun) return;
    if (!S.games.length) $('games').innerHTML = `<span class="muted">Couldn't load the games (${esc(e.message)}). Retrying…</span>`;
  }
  boardTimer = setTimeout(loadBoard, BOARD_POLL);
}

function openGame(id) {
  if (!/^\d+$/.test(id)) return;
  Object.assign(S, { id, game: null, seen: null, fresh: new Set(), tfPeriod: 0, okAt: 0, error: '', partial: false });
  S.track = store.get(`game:${id}`, { snap: null, log: [], at: 0 });
  fails = 0;
  history.replaceState(null, '', `#${id}`);
  $('head').innerHTML = ''; $('banner').innerHTML = ''; $('tabs').hidden = true;
  $('view').innerHTML = '<p class="muted">Loading game…</p>';
  drawGames(); loadGame();
}

async function loadGame() {
  clearTimeout(gameTimer);
  const run = ++gameRun;
  let wait = POLL.in;
  try {
    const g = F.parseGame(await getJson(`${API}/summary?event=${S.id}`));
    if (run !== gameRun) return;
    const { snap, found, partial } = F.diffFeed(S.track.snap, g.events);
    S.partial = partial;
    if (!partial) {
      const at = Date.now();
      S.track = { snap, at, log: [...S.track.log, ...found.map(c => ({ ...c, at }))] };
      store.set(`game:${S.id}`, S.track);
      S.fresh = new Set(S.seen ? g.events.filter(e => !S.seen.has(e.id)).map(e => e.id) : []);
      S.seen = new Set(g.events.map(e => e.id));
      S.game = g;
    }
    S.okAt = Date.now(); S.error = ''; fails = 0;
    wait = POLL[g.state] || POLL.pre;
    draw();
  } catch (e) {
    if (run !== gameRun) return;
    console.warn(e);
    S.error = e.message;
    wait = Math.min(60000, POLL.in * 2 ** ++fails);   // back off if ESPN is struggling
    if (!S.game) $('view').innerHTML = `<p class="muted">Couldn't load this game (${esc(e.message)}). Retrying…</p>`;
  }
  drawFresh();
  gameTimer = setTimeout(loadGame, wait);
}

/* ---------- Pieces ---------- */

const pct = (m, a) => (a ? (100 * m / a).toFixed(0) : '–');
const nm = id => esc(S.game.players.get(id)?.name || '');
const short = id => esc(S.game.players.get(id)?.short || 'Unknown');
const teamOf = id => (id === S.game.away.id ? S.game.away : S.game.home);
const when = e => `${esc(e.clockText)} ${F.periodName(e.period)}`;
const shotWord = e => `<span class="pill ${e.made ? 'yes' : 'no'}">${e.made ? 'Made' : 'Missed'} ${e.pa}</span>${e.dunk ? ' <span class="tag">Dunk</span>' : ''}${e.heaveMiss ? ' <span class="tag">Heave</span>' : ''}`;
const banner = t => `<div class="team" style="--c:${t.color}"><img src="${t.logo}" alt="">${esc(t.name)}</div>`;
const seg = (name, opts, on) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button data-${name}="${v}" class="${String(v) === String(on) ? 'on' : ''}" aria-pressed="${String(v) === String(on)}">${l}</button>`).join('')}</div>`;
const star = id => `<button class="star ${S.stars.has(id) ? 'on' : ''}" data-star="${id}" aria-label="Key player" aria-pressed="${S.stars.has(id)}" title="Key player">${S.stars.has(id) ? '★' : '☆'}</button>`;
const both = fn => `<div class="cols">${[S.game.away, S.game.home].map(fn).join('')}</div>`;

function drawGames() {
  $('games').innerHTML = S.games.map(g => {
    const row = t => `<span class="gt"><img src="${t.logo}" alt="">${esc(t.abbr)}<b>${g.state === 'pre' ? '' : esc(t.score)}</b></span>`;
    const time = g.state === 'pre' ? new Date(g.date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : esc(g.detail);
    return `<button data-game="${g.id}" class="gcard ${g.state} ${g.id === S.id ? 'on' : ''}">${row(g.away)}${row(g.home)}<small>${time}</small></button>`;
  }).join('') || '<span class="muted">No games on this date.</span>';
}

function drawFresh() {
  const el = $('fresh'), g = S.game;
  if (!g) { el.textContent = ''; return; }
  const age = Math.round((Date.now() - S.okAt) / 1000), late = g.state === 'in' && (age > 20 || S.partial);
  el.className = `fresh ${late || S.error ? 'late' : g.state}`;
  el.textContent = S.partial ? 'ESPN sent a partial feed, holding the last good one' : late || S.error ? `Delayed · last update ${age}s ago`
    : g.state === 'in' ? `Live · ${age}s ago` : g.state === 'post' ? 'Final' : 'Not started';
}

function drawBanner() {
  const c = S.track.log.at(-1);
  $('banner').innerHTML = c && Date.now() - c.at < BANNER_MS && c.at !== S.dismissed
    ? `<div class="alert" role="alert"><b>Stat correction</b> ${esc(c.what)} · ${when(c)} · ${esc(c.now || c.was)}<button data-dismiss="${c.at}" aria-label="Dismiss">✕</button></div>` : '';
}

/* ---------- Tabs ---------- */

// Each team's shooting, every shot next to only the first shot of each possession.
function breakdown() {
  const g = S.game, ev = F.inSpan(g.events, S.span), rows = [['All shots', F.shotLines(ev)], ['First shot of possession', F.shotLines(ev.filter(e => e.first))]];
  const split = (two, three) => {
    const n = two + three, p = n ? Math.round(100 * two / n) : 0;
    return `<td class="c"><b>${two}</b> <span class="muted">vs</span> <b>${three}</b><small>${n ? `${p}% / ${100 - p}%` : '–'}</small></td>`;
  };
  return seg('span', Object.keys(F.SPANS).map(k => [k, k]), S.span) + both(t => `<section class="box scroll">${banner(t)}<table class="split"><thead><tr><th></th><th class="c">Shooting %</th><th class="c">Made: 2s vs 3s</th><th class="c">Attempted: 2s vs 3s</th></tr></thead><tbody>${rows.map(([label, l]) => {
    const x = l.team(t.id);
    return `<tr><td class="l">${label}</td><td class="c"><b>${x.fga ? `${(100 * x.fgm / x.fga).toFixed(1)}%` : '–'}</b><small>${x.fgm}-${x.fga}</small></td>${split(x.m2, x.m3)}${split(x.a2, x.a3)}</tr>`;
  }).join('')}</tbody></table></section>`);
}

function liveTab() {
  const g = S.game, all = F.shotLines(g.events), shots = F.withAnchors(g.events).reverse();
  const floor = both(t => {
    const f = F.floor(g, t.id);
    const rows = f.on.map(p => {
      const l = all.player(p.id);
      return `<tr class="${p.fresh ? 'in' : ''}"><td class="num">${esc(p.jersey)}</td><td class="l">${star(p.id)}${esc(p.name)}${p.starter ? '' : ' <span class="tag">Bench</span>'}${p.fresh ? ' <span class="up">▲</span>' : ''}</td>
        <td>${l.pts}</td><td>${l.fgm}-${l.fga}</td><td>${l.m2}-${l.a2}</td><td>${l.m3}-${l.a3}</td></tr>`;
    }).join('');
    const subs = f.subs.map(s => `<div class="sub ${S.fresh.has(s.id) ? 'new' : ''}"><span class="t">${when(s)}</span><span class="up">▲</span> ${short(s.player)} <span class="down">▼</span> ${short(s.player2)}</div>`).join('');
    return `<section class="box">${banner(t)}${f.on.length ? `<table><thead><tr><th></th><th class="l">Player</th><th>PTS</th><th>FG</th><th>2P</th><th>3P</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted pad">Lineup not posted yet.</p>'}${subs}</section>`;
  });

  const feed = (title, list, showTeam) => `<section class="box">${title}${list.length ? `<table><thead><tr><th class="l">After</th><th class="l">Player</th><th class="l">Result</th><th>Time</th></tr></thead><tbody>${list.slice(0, 5).map(e =>
    `<tr class="${S.fresh.has(e.id) ? 'new' : ''}"><td class="l">${e.after}</td><td class="l">${showTeam ? `<span class="muted">${esc(teamOf(e.team).abbr)}</span> ` : ''}${short(e.player)}</td><td class="l">${shotWord(e)}</td><td>${when(e)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted pad">None yet.</p>'}</section>`;
  const feeds = `<div class="cols three">${feed(banner(g.away), shots.filter(e => e.team === g.away.id))}${feed('<div class="team">Made field goals</div>', shots.filter(e => e.made), true)}${feed(banner(g.home), shots.filter(e => e.team === g.home.id))}</div>`;

  let auto = false;
  const keys = both(t => {
    const mine = [...g.players.values()].filter(p => p.team === t.id);
    let list = mine.filter(p => S.stars.has(p.id));
    if (!list.length) { auto = true; list = mine.filter(p => p.played).sort((a, b) => all.player(b.id).pts - all.player(a.id).pts || b.min - a.min).slice(0, 2); }
    return `<div>${list.map(p => {
      const l = all.player(p.id), recent = shots.filter(e => e.player === p.id).slice(0, 5);
      return `<section class="box key" style="--c:${t.color}"><div class="khead">${star(p.id)}<b>${esc(p.name)}</b><span class="muted">${p.onFloor ? 'On floor' : 'Off floor'}</span><span class="r"><b>${l.pts}</b> PTS · <b>${l.fgm}-${l.fga}</b> FG · <b>${l.m3}-${l.a3}</b> 3P</span></div>
        <div class="recent">${recent.map(e => `<span class="${S.fresh.has(e.id) ? 'new' : ''}">${shotWord(e)} <small>${when(e)}</small></span>`).join('') || '<span class="muted">No shots yet.</span>'}</div></section>`;
    }).join('') || '<p class="muted">No players yet.</p>'}</div>`;
  });

  const p = S.tfPeriod || Math.max(1, g.lastPeriod), tf = F.timeframes(g, p);
  const cells = fn => tf.map(w => `<td class="${w.current ? 'cur' : ''}">${fn(w)}</td>`).join('');
  const frames = `<div class="box scroll"><table class="tf"><thead><tr><th class="l">Minute</th>${tf.map(w => `<th class="${w.current ? 'cur' : ''}">${w.label}</th>`).join('')}</tr></thead><tbody>
    <tr><td class="l">${esc(g.away.abbr)}</td>${cells(w => (w.started ? w.away : ''))}</tr><tr><td class="l">${esc(g.home.abbr)}</td>${cells(w => (w.started ? w.home : ''))}</tr>
    <tr><td class="l">Both scored</td>${cells(w => (w.both ? `<span class="pill ${w.both === 'Yes' ? 'yes' : 'no'}">${w.both}</span>` : ''))}</tr></tbody></table></div>`;
  const periods = Array.from({ length: Math.max(4, g.lastPeriod) }, (_, i) => [i + 1, F.periodName(i + 1)]);

  return `${breakdown()}<h2>On the floor</h2>${floor}<h2>Latest shots</h2>${feeds}<h2>Key players ${auto ? '<small>Top scorers until you star someone</small>' : ''}</h2>${keys}<h2>Both teams to score, by minute</h2>${seg('tf', periods, p)}${frames}`;
}

function playersTab() {
  const g = S.game, l = F.shotLines(F.inSpan(g.events, S.span)), full = S.span === 'Game';
  const cells = x => `<td><b>${x.pts}</b></td><td>${x.fgm}-${x.fga}</td><td>${pct(x.fgm, x.fga)}</td><td>${x.m2}-${x.a2}</td><td>${pct(x.m2, x.a2)}</td><td>${x.m3}-${x.a3}</td><td>${pct(x.m3, x.a3)}</td><td>${x.dunks}</td>`;
  return seg('span', Object.keys(F.SPANS).map(k => [k, k]), S.span) + both(t => {
    const list = [...g.players.values()].filter(p => p.team === t.id && p.played)
      .sort((a, b) => l.player(b.id).fga - l.player(a.id).fga || l.player(b.id).pts - l.player(a.id).pts || b.min - a.min);
    return `<section class="box scroll">${banner(t)}<table><thead><tr><th class="l">Player</th>${full ? '<th>MIN</th>' : ''}<th>PTS</th><th>FG</th><th>FG%</th><th>2P</th><th>2P%</th><th>3P</th><th>3P%</th><th>DNK</th></tr></thead><tbody>
      ${list.map(p => `<tr><td class="l">${star(p.id)}${esc(p.name)}${p.onFloor && g.state === 'in' ? ' <span class="dot" title="On the floor"></span>' : ''}</td>${full ? `<td>${p.min}</td>` : ''}${cells(l.player(p.id))}</tr>`).join('')}
      <tr class="total"><td class="l">Team</td>${full ? '<td></td>' : ''}${cells(l.team(t.id))}</tr></tbody></table></section>`;
  });
}

function firstsTab() {
  const g = S.game, ev = F.inSpan(g.events, S.firstSpan);
  const val = (e, result) => (e ? `<b>${short(e.player)}</b> ${result ? shotWord(e) : `<span class="tag">${e.pa}PT</span>`}<small>${when(e)}</small>` : '<span class="muted">–</span>');
  const card = (title, id) => {
    const f = F.firsts(ev, id);
    return `<section class="box">${title}<dl><dt>First attempt</dt><dd>${val(f.attempt, true)}</dd><dt>First basket</dt><dd>${val(f.make)}</dd><dt>First 3 made</dt><dd>${val(f.three)}</dd><dt>First dunk made</dt><dd>${val(f.dunk)}</dd></dl></section>`;
  };
  const tip = S.firstSpan === 'Game' && F.openingTip(g);
  const tipHtml = tip ? `<div class="box tip"><span class="muted">Opening tip</span> ${tip.jumpers.map(p => `<b>${esc(p.name)}</b>`).join(' vs ')} ${tip.winner ? `<span class="pill yes">${esc(teamOf(tip.winner).abbr)} won</span>` : ''}</div>` : '';
  const cell = e => (e ? `${shotWord(e)} <small>${when(e)}</small>` : '<span class="muted">–</span>');
  const tables = both(t => {
    const rows = [...g.players.values()].filter(p => p.team === t.id && p.played).map(p => ({ p, f: F.playerFirsts(ev, p.id) }))
      .filter(r => r.f.attempt || (r.p.starter && S.firstSpan === 'Game')).sort((a, b) => b.p.starter - a.p.starter);
    return `<section class="box scroll">${banner(t)}<table><thead><tr><th class="l">Player</th><th class="l">First attempt</th><th class="l">First basket</th><th class="l">First 3 attempt</th></tr></thead><tbody>${rows.map(({ p, f }) =>
      `<tr><td class="l">${star(p.id)}${esc(p.name)}${p.starter ? '' : ' <span class="tag">Bench</span>'}</td><td class="l">${cell(f.attempt)}</td><td class="l">${cell(f.make)}</td><td class="l">${cell(f.three)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted l">No shots yet.</td></tr>'}</tbody></table></section>`;
  });
  return `${seg('first', ['Game', '2H', 'Q2', 'Q3', 'Q4'].map(k => [k, k]), S.firstSpan)}${tipHtml}<div class="cols three">${card('<div class="team">Either team</div>')}${card(banner(g.away), g.away.id)}${card(banner(g.home), g.home.id)}</div><h2>By player</h2>${tables}`;
}

function correctionsTab() {
  const log = [...S.track.log].reverse();
  const note = '<p class="muted">Changes ESPN makes to shots and turnovers after posting them, since you first opened this game in this browser.</p>';
  if (!log.length) return `${note}<p>None so far.</p>`;
  return `${note}<div class="box scroll"><table><thead><tr><th class="l">Seen</th><th class="l">Game time</th><th class="l">Change</th><th class="l">Was</th><th class="l">Now</th></tr></thead><tbody>${log.map(c =>
    `<tr><td class="l">${new Date(c.at).toLocaleTimeString()}</td><td class="l">${when(c)}</td><td class="l"><b>${esc(c.what)}</b></td><td class="l wrap">${esc(c.was) || '–'}</td><td class="l wrap">${esc(c.now) || '–'}</td></tr>`).join('')}</tbody></table></div>`;
}

function draw() {
  const g = S.game;
  if (!g) return;
  const side = (t, c) => `<div class="side ${c}"><img src="${t.logo}" alt=""><span>${esc(t.name)}</span><b>${g.state === 'pre' ? '' : esc(t.score)}</b></div>`;
  $('head').innerHTML = `<div class="score">${side(g.away, 'a')}<div class="clock">${g.state === 'pre' ? new Date(g.date).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : esc(g.detail)}</div>${side(g.home, 'h')}</div>`;
  $('tabs').hidden = false;
  $('tabs').innerHTML = TABS.map(t => `<button data-tab="${t}" class="${t === S.tab ? 'on' : ''}" aria-pressed="${t === S.tab}">${t}${t === 'Corrections' && S.track.log.length ? ` <span class="count">${S.track.log.length}</span>` : ''}</button>`).join('');
  drawBanner();
  $('view').innerHTML = g.state === 'pre' && !g.events.length ? '<p class="muted">This fills in by itself once the game tips off.</p>'
    : { Live: liveTab, Players: playersTab, Firsts: firstsTab, Corrections: correctionsTab }[S.tab]();
}

/* ---------- Clicks ---------- */

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.game) return openGame(d.game);
  if (d.star) { S.stars.has(d.star) ? S.stars.delete(d.star) : S.stars.add(d.star); store.set('stars', [...S.stars]); }
  else if (d.tab) S.tab = d.tab;
  else if (d.span) S.span = d.span;
  else if (d.first) S.firstSpan = d.first;
  else if (d.tf) S.tfPeriod = Number(d.tf);
  else if (d.dismiss) S.dismissed = Number(d.dismiss);
  else return;
  draw();
});
$('date').addEventListener('change', e => { S.date = e.target.value; S.id = ''; S.game = null; gameRun++; clearTimeout(gameTimer); $('head').innerHTML = ''; $('tabs').hidden = true; loadBoard(); });
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== S.id) openGame(id); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.id) loadGame(); });
setInterval(() => { drawFresh(); if (S.game) drawBanner(); }, 1000);

// Forget games not opened in the last 3 days.
try {
  for (const k of Object.keys(localStorage)) if (k.startsWith('nls:game:') && Date.now() - (store.get(k.slice(4), {}).at || 0) > 3 * 864e5) localStorage.removeItem(k);
} catch { /* storage blocked */ }

if (/^#\d+$/.test(location.hash)) openGame(location.hash.slice(1));
loadBoard();
