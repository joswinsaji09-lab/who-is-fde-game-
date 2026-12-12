// Automated multiplayer logic test: spins up socket clients against a running server.
// Usage: start the server (npm start), then: npm test   (or SERVER=http://host:port npm test)
import { io } from 'socket.io-client';

const URL = process.env.SERVER || 'http://localhost:3000';
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✔', msg); } else { failed++; console.log('  ✘', msg); } };
const connect = () => new Promise((res) => { const s = io(URL, { transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); });
const call = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
const once = (s, ev) => new Promise((res) => s.once(ev, res));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ANSWERS = { 1: ['dashboard', 'ai', 'sync'], 2: ['1-2', '3-4', '4-3'], 3: { wrong: 'lemon', fix: 'lemons' }, 4: ['database', 'api', 'ai', 'dashboard'], 5: 'logs' };
const sq = (s) => 'p:' + s.id;

// ===================================================== SOLO MODE
const [a, b, c, d] = await Promise.all([connect(), connect(), connect(), connect()]);
console.log('Room + lobby');
const created = await call(a, 'room:create', { name: 'Aleena', avatar: { color: 0, acc: 1 } });
ok(created.ok && /^[A-Z0-9]{4}$/.test(created.code) && created.lobby.mode === 'solo', 'host creates a room (default mode: every player for themselves)');
const code = created.code;
ok(!(await call(b, 'room:join', { code: 'ZZZZ', name: 'X' })).ok, 'joining a wrong code is rejected');
await call(b, 'room:join', { code, name: 'Joswin', avatar: { color: 0, acc: 0 } });
ok(!(await call(a, 'game:start', {})).ok, 'cannot start with fewer than the minimum players');
const lobbySeen = once(a, 'lobby:update');
await call(c, 'room:join', { code, name: 'Priya', avatar: { color: 2, acc: 2 } });
const lob = await lobbySeen;
ok(lob.players.length === 3 && new Set(lob.players.map((p) => p.avatar.color)).size === 3, 'all 3 players listed, each with a different colour');
ok(!(await call(b, 'game:start', {})).ok, 'only the host can start');
ok(!(await call(b, 'lobby:mode', { mode: 'teams' })).ok, 'only the host can change the game mode');

console.log('Solo game');
const startedB = once(b, 'game:started');
await call(a, 'game:start', {});
const gs = await startedB;
ok(gs.mode === 'solo' && Object.keys(gs.squads).length === 3, 'game starts with 3 separate players');
ok(Math.abs(gs.endTime - gs.serverNow - 300000) < 2000, 'timer is 5 minutes');
const late = await call(d, 'room:join', { code, name: 'Late' });
ok(!late.ok && /started/.test(late.error), 'late joiners are rejected after start');

a.emit('player:move', { x: 5, z: 1, ry: 1, moving: true, status: 'Moving' });
await sleep(250);
const state = await once(c, 'state');
const aRow = state.find((r) => r[0] === a.id);
ok(aRow && aRow[1] === 5 && aRow[2] === 1, "movement syncs: C sees A's new position");

const upd = once(b, 'mission:update');
const r1 = await call(a, 'task:submit', { mission: 1, answer: ANSWERS[1] });
const u1 = await upd;
ok(r1.correct && u1.squad === sq(a), 'A solves Mission 1');
ok(u1.progress[sq(a)].missions[1].done && !u1.progress[sq(b)].missions[1].done && !u1.progress[sq(c)].missions[1].done,
  "A's mission does NOT count for B or C");
ok(u1.progress[sq(a)].points === 150 && r1.first, 'points: A gets 100 + 50 bonus for solving Mission 1 first');
ok(!(await call(b, 'task:submit', { mission: 2, answer: ANSWERS[2] })).ok, 'B must still do Mission 1 first (own progress)');

const wrong = await call(b, 'task:submit', { mission: 1, answer: ['sync'] });
ok(wrong.ok && !wrong.correct && wrong.lockMs === 5000, 'wrong answer locks that mission for 5 seconds');
ok(wrong.lost === 0, 'points never go below 0 (B had 0, wrong answer → still 0)');
const tooSoon = await call(b, 'task:submit', { mission: 1, answer: ANSWERS[1] });
ok(!tooSoon.ok && /wait/.test(tooSoon.error), 'retry is blocked during the lock');

// A races to the end
const u2p = once(c, 'mission:update');
for (let i = 2; i <= 5; i++) await call(a, 'task:submit', { mission: i, answer: ANSWERS[i] });
ok((await u2p).endTime === gs.endTime, 'wrong answers do not cut the shared timer');
a.emit('player:move', { x: 40, z: 4, ry: 0, moving: false });
await sleep(150);
const fin = once(c, 'squad:finished');
const dep = await call(a, 'deploy', {});
const f = await fin;
ok(dep.ok && f.squad === sq(a) && f.place === 1, 'A deploys alone (solo) and takes 1st place');
ok(f.leaderboard[0].label === 'Aleena' && f.leaderboard[0].finished, 'leaderboard ranks Aleena first');

// B finishes second, C still playing
await sleep(5100); // B's lock expires
for (let i = 1; i <= 5; i++) await call(b, 'task:submit', { mission: i, answer: ANSWERS[i] });
await call(c, 'task:submit', { mission: 1, answer: ANSWERS[1] });
b.emit('player:move', { x: 41, z: 6, ry: 0, moving: false });
await sleep(150);
const fin2 = once(a, 'squad:finished');
await call(b, 'deploy', {});
const f2 = await fin2;
ok(f2.place === 2, 'B deploys second; game keeps running for C');
ok(f2.points >= 100 * 5 + 200 && f2.points < 100 * 5 + 200 + 300, `B's points = 5×100 + 200 deploy + time bonus (${f2.points})`);
for (let i = 2; i <= 5; i++) await call(c, 'task:submit', { mission: i, answer: ANSWERS[i] });
c.emit('player:move', { x: 38, z: 6, ry: 0, moving: false });
await sleep(150);
const over = once(a, 'game:over');
await call(c, 'deploy', {});
const res = await over;
ok(res.reason === 'all-finished' && res.leaderboard.map((r) => r.label).join(',') === 'Aleena,Joswin,Priya', 'game ends when everyone has deployed; final leaderboard by points 1-2-3');
ok(res.leaderboard[0].points > res.leaderboard[1].points, `Aleena has the most points (${res.leaderboard.map((r) => r.points).join(' / ')})`);

// ===================================================== TEAMS MODE
console.log('Teams mode');
const reset = once(c, 'lobby:reset');
await call(a, 'game:lobby', {});
await reset;
await call(d, 'room:join', { code, name: 'Rahul', avatar: { color: 3 } });
const modeUpd = once(b, 'lobby:update');
ok((await call(a, 'lobby:mode', { mode: 'teams' })).ok, 'host switches to Teams');
const ml = await modeUpd;
ok(ml.mode === 'teams' && ml.players.every((p) => p.team >= 1 && p.team <= 3), 'every player is put in a team automatically');
// A+B = Team 1, C+D = Team 2
await call(a, 'lobby:team', { team: 1 }); await call(b, 'lobby:team', { team: 1 });
await call(c, 'lobby:team', { team: 2 });
const lastUpd = once(a, 'lobby:update');
await call(d, 'lobby:team', { team: 2 });
const tl = await lastUpd;
ok(tl.players.filter((p) => p.team === 1).length === 2 && tl.players.filter((p) => p.team === 2).length === 2, 'players choose their own team');
const tStart = once(c, 'game:started');
await call(a, 'game:start', {});
const tg = await tStart;
ok(tg.mode === 'teams' && Object.keys(tg.squads).sort().join() === 't1,t2', 'game starts with Team 1 vs Team 2');
const tu = once(d, 'mission:update');
await call(a, 'task:submit', { mission: 1, answer: ANSWERS[1] });
const tuv = await tu;
ok(tuv.progress.t1.missions[1].done && !tuv.progress.t2.missions[1].done, "A's mission counts for teammate B, not for Team 2");
ok((await call(b, 'task:submit', { mission: 2, answer: ANSWERS[2] })).correct, 'teammate B can continue with Mission 2');
for (let i = 3; i <= 5; i++) await call(i % 2 ? a : b, 'task:submit', { mission: i, answer: ANSWERS[i] });
a.emit('player:move', { x: 40, z: 4, ry: 0, moving: false });
b.emit('player:move', { x: 10, z: 2, ry: 0, moving: false });
await sleep(150);
const notAll = await call(a, 'deploy', {});
ok(!notAll.ok && /Joswin/.test(notAll.error), 'team deploy waits until every teammate is in the Command Centre');
b.emit('player:move', { x: 41, z: 6, ry: 0, moving: false });
await sleep(150);
const tf = once(c, 'squad:finished');
await call(a, 'deploy', {});
const tfv = await tf;
ok(tfv.label === 'Team 1' && tfv.place === 1, 'Team 1 deploys → 1st place, Team 2 still playing');

console.log('Leaving');
const hostLeft = once(b, 'lobby:update');
a.disconnect();
const hl = await hostLeft;
ok(hl.hostId !== a.id, 'host role passes on when the host leaves');

for (const s of [b, c, d]) s.disconnect();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
