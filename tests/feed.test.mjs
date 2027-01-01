import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/feed.js';

let n = 0;
const ev = o => ({ id: String(++n), kind: 'shot', pa: 2, made: false, pts: 0, player: 'p1', team: 'A', dunk: false, period: 1, clock: 600, clockText: '10:00', text: 'x', ...o });

test('clock', () => { assert.equal(F.clockSeconds('4:09'), 249); assert.equal(F.clockSeconds('32.5'), 32.5); assert.equal(F.clockSeconds(''), 0); });

test('text color on team colors', () => { assert.equal(F.textOn('#000000'), '#fff'); assert.equal(F.textOn('#fdb927'), '#111'); assert.equal(F.textOn('#552583'), '#fff'); });

test('dark teams use their second color for edges', () => { assert.equal(F.edgeColor('#0a2240', '#b4975a'), '#b4975a'); assert.equal(F.edgeColor('#552583', '#fdb927'), '#552583'); });

test('minute windows include their low end', () => {
  const g = { state: 'in', lastPeriod: 1, away: { id: 'A' }, home: { id: 'B' }, events: [ev({ clock: 660, made: true, pts: 2 }), ev({ clock: 659, made: true, pts: 3, team: 'B' })] };
  const [a, b] = F.timeframes(g, 1);
  assert.deepEqual([a.away, a.home, a.both], [2, 0, 'No']);
  assert.deepEqual([b.away, b.home, b.both, b.current], [0, 3, '', true]);
  g.events.pop();                                   // at exactly 11:00 the first minute is still open
  assert.equal(F.timeframes(g, 1)[0].both, '');
});

test('free throws do not move the "after" score', () => {
  const rows = F.withAnchors([ev({ made: true, pts: 2, away: 2, home: 0 }), ev({ kind: 'ft', made: true, pts: 1, away: 3, home: 0 }), ev({})]);
  assert.deepEqual(rows.map(r => r.after), ['0-0', '2-0']);
});

test('missed heave counts for the team only', () => {
  const l = F.shotLines([ev({ pa: 3, heaveMiss: true })]);
  assert.equal(l.player('p1').fga, 0); assert.equal(l.team('A').a3, 1);
});

test('second chance points', () => {
  const A = o => ev({ type: 'Jump Shot', ...o }), ft = (type, made) => A({ kind: 'ft', type: `Free Throw - ${type}`, made, pts: made ? 1 : 0 });
  const oreb = () => A({ kind: 'other', type: 'Offensive Rebound' }), make = o => A({ made: true, pts: 2, ...o });
  const pts = list => { F.markFirstShots(list); return list.reduce((n, e) => n + (e.second ? e.pts : 0), 0); };
  assert.equal(pts([A(), oreb(), make(), ft('1 of 1', true)]), 3);
  assert.equal(pts([make(), make({ team: 'B' })]), 0);
  assert.equal(pts([A(), oreb(), make({ team: 'B' })]), 0);
  assert.equal(pts([ft('1 of 2', false), oreb(), ft('2 of 2', true)]), 0);            // no real rebound
  assert.equal(pts([ft('2 of 2', false), oreb(), make()]), 2);
  assert.equal(pts([ft('Flagrant 2 of 2', false), oreb(), make()]), 0);
  assert.equal(pts([A(), oreb(), ft('Technical', true)]), 0);
});

test('first shot of the possession', () => {
  const A = o => ev({ type: 'Jump Shot', ...o }), B = o => A({ team: 'B', ...o });
  const oreb = () => A({ kind: 'other', type: 'Offensive Rebound' }), dreb = () => B({ kind: 'other', type: 'Defensive Rebound' });
  const flags = list => { F.markFirstShots(list); return F.shotsOf(list).map(e => e.first); };
  assert.deepEqual(flags([A(), oreb(), A(), dreb(), B()]), [true, false, true]);
  assert.deepEqual(flags([A(), dreb(), B({ kind: 'turnover', type: 'Bad Pass Turnover' }), A()]), [true, true]);
  // missed free throw rebounded by the shooters: their next shot is still the first of the trip
  assert.deepEqual(flags([A({ kind: 'ft', type: 'Free Throw - 2 of 2' }), oreb(), A()]), [true]);
  // and-one missed and rebounded: second chance
  assert.deepEqual(flags([A({ made: true }), A({ kind: 'ft', type: 'Free Throw - 1 of 1' }), oreb(), A()]), [true, false]);
  // a technical free throw by the other team doesn't end the possession
  assert.deepEqual(flags([A(), B({ kind: 'ft', type: 'Free Throw - Technical' }), oreb(), A()]), [true, false]);
  assert.deepEqual(flags([A(), A({ period: 2 })]), [true, true]);
});
