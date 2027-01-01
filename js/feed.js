// Pure functions: ESPN payload in, plain data out. No DOM here, so tests can run it in Node.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "4:09" -> 249. Under a minute ESPN sends "32.0" with no colon.
export function clockSeconds(text) {
  const parts = String(text ?? '').split(':').map(Number);
  if (!parts.length || parts.some(Number.isNaN)) return 0;
  return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
}

export const periodLength = p => (p <= 4 ? 720 : 300);
export const periodName = p => (p <= 4 ? `Q${p}` : p === 5 ? 'OT' : `${p - 4}OT`);

// Relative luminance, 0 (black) to 1 (white).
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// White or near-black, whichever has more contrast on this background.
export function textOn(hex) {
  const lum = luminance(hex);
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.056 ? '#fff' : '#111';
}

// The team color for thin lines: black and navy disappear on the dark page, so those teams use their second color.
export const edgeColor = (main, alt) => (luminance(main) < 0.03 && luminance(alt) > luminance(main) ? alt : main);

function team(c) {
  const t = c.team, hex = v => (/^[0-9a-f]{6}$/i.test(v) ? `#${v}` : '#424A57'), color = hex(t.color);
  return {
    id: t.id, abbr: t.abbreviation, name: t.displayName, color, edge: edgeColor(color, hex(t.alternateColor)),
    logo: `https://a.espncdn.com/i/teamlogos/nba/500-dark/${encodeURIComponent(String(t.abbreviation).toLowerCase())}.png`,
    score: c.score ?? '',
  };
}

export function parseScoreboard(d) {
  return (d.events || []).map(e => {
    const c = e.competitions[0], st = e.status.type;
    const side = s => team(c.competitors.find(x => x.homeAway === s));
    return { id: e.id, date: e.date, state: st.state, detail: st.shortDetail, away: side('away'), home: side('home') };
  });
}

export function parseGame(d) {
  const comp = d.header.competitions[0], st = comp.status.type;
  const side = s => team(comp.competitors.find(x => x.homeAway === s));
  const away = side('away'), home = side('home'), players = new Map();
  for (const t of d.boxscore?.players || []) {
    const s = t.statistics?.[0];
    for (const a of s?.athletes || []) {
      const stat = k => a.stats?.[s.names.indexOf(k)];
      players.set(a.athlete.id, {
        id: a.athlete.id, name: a.athlete.displayName, short: a.athlete.shortName || a.athlete.displayName,
        jersey: a.athlete.jersey || '', team: t.team.id, starter: !!a.starter, onFloor: !!a.active,
        min: Number(stat('MIN')) || 0, pts: Number(stat('PTS')) || 0, played: !!a.stats?.length && !a.didNotPlay,
      });
    }
  }
  const events = (d.plays || []).map(p => {
    const type = (p.type?.text || '').replace(/\s+/g, ' '), pa = p.pointsAttempted;
    const kind = p.shootingPlay && (pa === 2 || pa === 3) ? 'shot' : p.type?.id === '615' ? 'jump' : /turnover/i.test(type) ? 'turnover' : p.shootingPlay ? 'ft' : 'other';
    const made = !!p.scoringPlay;
    return {
      id: p.id, kind, type, text: (p.text || '').replace(/\s+/g, ' '), period: p.period?.number || 0,
      clockText: p.clock?.displayValue || '', clock: clockSeconds(p.clock?.displayValue),
      team: p.team?.id || '', player: p.participants?.[0]?.athlete?.id || '',
      player2: p.participants?.[1]?.athlete?.id || '',
      pa: kind === 'shot' ? pa : 0, made, pts: made ? p.scoreValue || 0 : 0,
      dunk: kind === 'shot' && /\bdunk/i.test(type),
      // A missed end-of-quarter heave is charged to the team, not the player.
      heaveMiss: kind === 'shot' && !made && /\bheave\b/i.test(type),
      away: p.awayScore, home: p.homeScore, end: /^End (Period|Game)/i.test(type),
    };
  });
  markFirstShots(events);
  return { state: st.state, detail: st.shortDetail, date: comp.date, away, home, players, events, lastPeriod: Math.max(0, ...events.map(e => e.period)) };
}

// ESPN also logs a team "offensive rebound" when a free throw is missed with more to come, or when the shooters keep
// the ball anyway (flagrant, clear path). Nobody rebounded those, so they don't start a second chance.
const deadBall = ft => {
  const [, n, of] = /(\d) of (\d)/.exec(ft.type) || [];
  return n !== of || /Flagrant|Clear Path/.test(ft.type);
};

// Sets e.first on the first field goal attempt of each possession; shots after an offensive rebound aren't first.
// Sets e.second on everything after an offensive rebound in the same possession (for second chance points).
// The possession changes when the team with the ball changes (same rule as NBA PreGame) and at each period start.
export function markFirstShots(events) {
  let team = '', period = 0, shot = false, over = false, second = false, last = null;
  for (const e of events) {
    if (e.period !== period) { period = e.period; team = ''; last = null; }
    const oreb = e.type === 'Offensive Rebound';
    const hasBall = e.kind === 'shot' || e.kind === 'turnover' || oreb || e.type === 'Defensive Rebound'
      || (/^Free Throw/.test(e.type) && !/Technical/.test(e.type));
    if (!hasBall || !e.team) continue;
    // `over`: this team just scored or turned it over, so another shot without a rebound is a new trip
    // (the feed skipped the other team's possession).
    if (e.team !== team || (over && e.kind === 'shot')) { team = e.team; shot = false; second = false; }
    if (oreb && !(last && /^Free Throw/.test(last.type) && deadBall(last))) second = true;
    e.second = second;
    last = e;
    over = false;
    if (e.kind === 'shot') { e.first = !shot; shot = true; over = e.made; }
    else if (e.kind === 'turnover') over = true;
  }
}

export const SPANS = { Game: [1, 99], '1H': [1, 2], '2H': [3, 99], Q1: [1, 1], Q2: [2, 2], Q3: [3, 3], Q4: [4, 4] };
export const inSpan = (events, span) => events.filter(e => e.period >= SPANS[span][0] && e.period <= SPANS[span][1]);

const line = () => ({ pts: 0, fgm: 0, fga: 0, m2: 0, a2: 0, m3: 0, a3: 0, dunks: 0 });
function addTo(l, e) {
  l.pts += e.pts;
  if (e.kind !== 'shot') return;
  l.fga++; l[`a${e.pa}`]++;
  if (e.made) { l.fgm++; l[`m${e.pa}`]++; if (e.dunk) l.dunks++; }
}

export function shotLines(events) {
  const players = new Map(), teams = new Map();
  const get = (m, k) => m.get(k) || m.set(k, line()).get(k);
  for (const e of events) {
    if (e.kind !== 'shot' && e.kind !== 'ft') continue;
    if (e.team) addTo(get(teams, e.team), e);
    if (e.player && !e.heaveMiss) addTo(get(players, e.player), e);
  }
  return { players, teams, player: id => players.get(id) || line(), team: id => teams.get(id) || line() };
}

export const shotsOf = events => events.filter(e => e.kind === 'shot');

// Score as it stood after the previous made field goal: free throws don't move it.
export function withAnchors(events) {
  let a = 0, h = 0;
  return shotsOf(events).map(e => {
    const row = { ...e, after: `${a}-${h}` };
    if (e.made) { a = e.away; h = e.home; }
    return row;
  });
}

export function firsts(events, teamId) {
  const s = shotsOf(events).filter(e => !teamId || e.team === teamId);
  return { attempt: s[0], make: s.find(e => e.made), three: s.find(e => e.made && e.pa === 3), dunk: s.find(e => e.made && e.dunk) };
}

export function playerFirsts(events, id) {
  const s = shotsOf(events).filter(e => e.player === id && !e.heaveMiss);
  return { attempt: s[0], make: s.find(e => e.made), three: s.find(e => e.pa === 3) };
}

// ESPN's team on the jump ball isn't reliable, so the winner is whoever has the ball on the next shot or turnover.
export function openingTip(g) {
  const i = g.events.findIndex(e => e.kind === 'jump' && e.period === 1);
  if (i < 0 || g.events[i].clock < 700) return null;
  const j = g.events[i], next = g.events.slice(i + 1).find(e => e.team && (e.kind === 'shot' || e.kind === 'turnover'));
  return { jumpers: [j.player, j.player2].map(id => g.players.get(id)).filter(Boolean), winner: next?.team || '' };
}

export function floor(g, teamId) {
  return [...g.players.values()].filter(p => p.team === teamId && p.onFloor).sort((a, b) => (Number(a.jersey) || 0) - (Number(b.jersey) || 0));
}

// One-minute windows, low end included: 11:00 is in 11:59-11:00, and 12:00 joins the first.
export const windowOf = e => Math.min(periodLength(e.period) / 60 - 1, Math.floor(e.clock / 60));

export function timeframes(g, period) {
  const ev = g.events.filter(e => e.period === period), n = periodLength(period) / 60;
  const over = g.state === 'post' || ev.some(e => e.end) || g.lastPeriod > period;
  const low = ev.length ? Math.min(...ev.map(e => e.clock)) : Infinity;
  return Array.from({ length: n }, (_, i) => {
    const m = n - 1 - i, inside = ev.filter(e => e.pts && windowOf(e) === m);
    const sum = id => inside.filter(e => e.team === id).reduce((t, e) => t + e.pts, 0);
    const away = sum(g.away.id), home = sum(g.home.id), done = ev.length > 0 && (over || low < m * 60);
    return {
      label: `${m}:59`, away, home, done, started: done || low < (m + 1) * 60 || (i === 0 && ev.length > 0),
      current: ev.length > 0 && !over && Math.min(n - 1, Math.floor(low / 60)) === m,
      both: away && home ? 'Yes' : done ? 'No' : '',
    };
  });
}
