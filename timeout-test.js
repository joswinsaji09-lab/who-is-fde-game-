// Checks the MISSION FAILED path. Start the server with a short round first:
//   GAME_SECONDS=4 MIN_PLAYERS=1 BRIEFING_SECONDS=0 npm start      then:  node tests/timeout-test.js
import { io } from 'socket.io-client';
const URL = process.env.SERVER || 'http://localhost:3000';
const s = io(URL, { transports: ['websocket'] });
await new Promise((r) => s.on('connect', r));
const room = await new Promise((r) => s.emit('room:create', { name: 'Solo' }, r));
const started = await new Promise((r) => { s.once('game:started', r); s.emit('game:start', {}, () => {}); });
const t0 = Date.now();
const over = await new Promise((r) => s.once('game:over', r));
const secs = (Date.now() - t0) / 1000;
const pass = over.reason === 'timeout' && over.leaderboard[0].finished === false && Math.abs(secs - (started.endTime - started.serverNow) / 1000) < 1;
console.log(pass ? `✔ timer ran out after ${secs.toFixed(1)}s → MISSION FAILED sent to players` : '✘ timeout test failed', over);
s.disconnect();
process.exit(pass ? 0 : 1);
