// Compare our numbers with ESPN's box score.  node tests/check-live.mjs [YYYYMMDD | saved.json ...]
import fs from 'node:fs';
import * as F from '../js/feed.js';
const API = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba', args = process.argv.slice(2);
const get = async u => (await fetch(u, { signal: AbortSignal.timeout(20000) })).json();
let docs;
if (args[0]?.endsWith('.json')) docs = args.map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
else {
  const board = F.parseScoreboard(await get(`${API}/scoreboard${args[0] ? `?dates=${args[0]}` : ''}`)).filter(g => g.state !== 'pre');
  docs = await Promise.all(board.map(g => get(`${API}/summary?event=${g.id}`)));
}
for (const d of docs) {
  const g = F.parseGame(d), l = F.shotLines(g.events), bad = []; let n = 0;
  for (const t of d.boxscore.players) for (const a of t.statistics[0].athletes) {
    if (!a.stats?.length) continue;
    const x = l.player(a.athlete.id), ours = `${x.pts} ${x.fgm}-${x.fga} ${x.m3}-${x.a3}`, box = `${a.stats[1]} ${a.stats[2]} ${a.stats[3]}`; n++;
    if (ours !== box) bad.push(`${a.athlete.displayName}: ours ${ours}, box ${box}`);
  }
  const chances = [g.away, g.home].map(t => {
    const mine = F.shotsOf(g.events).filter(e => e.team === t.id), first = mine.filter(e => e.first).length;
    // Independent check: a shot is a second chance only if the team rebounded a miss since the other team last had the ball.
    const odd = mine.filter(e => !e.first).filter(e => {
      const before = g.events.slice(0, g.events.indexOf(e)), i = before.findLastIndex(x => x.type === 'Offensive Rebound' && x.team === t.id);
      return i < 0 || before.slice(i).some(x => x.team && x.team !== t.id && ['shot', 'turnover'].includes(x.kind));
    }).length;
    return `${t.abbr} ${first} first + ${mine.length - first} second-chance = ${mine.length} FGA (${g.events.filter(e => e.type === 'Offensive Rebound' && e.team === t.id).length} off. rebounds, ${odd} unexplained)`;
  });
  const floors = [g.away, g.home].map(t => F.floor(g, t.id).on.length).join('/');
  // Replay the game a few plays at a time: nothing was really corrected, so anything found is a false alarm.
  let snap = null, alarms = 0;
  for (let i = 5; i <= g.events.length; i += 3) { const r = F.diffFeed(snap, g.events.slice(0, i)); snap = r.snap; alarms += r.found.length; }
  const pts = [g.away, g.home].map(t => `${l.team(t.id).pts}/${t.score}`).join(' ');
  console.log(`${g.away.abbr}@${g.home.abbr} ${g.detail}: players ${n - bad.length}/${n}, team pts (ours/ESPN) ${pts}, on floor ${floors}, tip ${F.openingTip(g)?.winner || '?'}, false alarms ${alarms}\n   ${chances.join('\n   ')}${bad.map(b => `\n   ${b}`).join('')}`);
}
