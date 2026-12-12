import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import {
  MISSIONS, GAME_SECONDS, MAX_PLAYERS, WRONG_LOCK_SECONDS, TEAM_COUNT, POINTS,
  roomAt, inCommandCentre, AVATAR_COLORS, AVATAR_ACCESSORIES,
} from '../public/js/map-data.js';
import { TASKS, publicTasks } from './tasks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
// Minimum players needed before the host can start. The event uses 3; run `npm run dev` (or MIN_PLAYERS=1) to try it alone.
const argMin = (process.argv.find((a) => a.startsWith('--min=')) || '').split('=')[1];
const MIN_PLAYERS = Math.max(1, Number(argMin || process.env.MIN_PLAYERS) || 3);
// Round length in seconds (GAME_SECONDS env var is only meant for quick testing).
const ROUND_SECONDS = Number(process.env.GAME_SECONDS) || GAME_SECONDS;
// Seconds of 'how to play' briefing shown to everyone before the clock starts.
const BRIEFING_SECONDS = Number(process.env.BRIEFING_SECONDS ?? 15);
const TICK_MS = 66; // ~15 network updates per second

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(ROOT, 'public')));
app.use('/vendor', express.static(path.join(ROOT, 'node_modules/three/build')));

app.get('/api/info', (_req, res) => {
  res.json({ lanIps: lanIps(), port: PORT, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS });
});

app.get('/api/qr', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https?:\/\//.test(url) || url.length > 500) return res.status(400).json({ error: 'bad url' });
  try {
    const dataUrl = await QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#1b1f3b', light: '#ffffff' } });
    res.json({ dataUrl });
  } catch {
    res.status(500).json({ error: 'qr failed' });
  }
});

app.get('/health', (_req, res) => res.send('ok'));

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

// ---------------------------------------------------------------- rooms
// A "squad" is whoever shares mission progress:
//   solo mode  -> every player is their own squad (individual progress, a race)
//   teams mode -> Team 1 / Team 2 / Team 3 share progress inside the team
const rooms = new Map(); // code -> room

function makeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function freshMissions() {
  const m = {};
  for (const mi of MISSIONS) m[mi.id] = { done: false, by: null, at: null };
  return m;
}

function cleanName(n) {
  return String(n || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Engineer';
}

function cleanAvatar(a) {
  const color = Math.min(AVATAR_COLORS.length - 1, Math.max(0, Number(a?.color) || 0));
  const acc = Math.min(AVATAR_ACCESSORIES.length - 1, Math.max(0, Number(a?.acc) || 0));
  return { color, acc };
}

function smallestTeam(room, exceptId) {
  const counts = Array(TEAM_COUNT).fill(0);
  for (const p of room.players.values()) if (p.id !== exceptId && p.team) counts[p.team - 1]++;
  return counts.indexOf(Math.min(...counts)) + 1;
}

function squadOf(room, p) {
  return room.mode === 'teams' ? 't' + p.team : 'p:' + p.id;
}

function lobbyInfo(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    mode: room.mode,
    teamCount: TEAM_COUNT,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, team: p.team })),
  };
}

function progressState(room) {
  return { progress: room.progress, squads: room.squads, startTime: room.startTime, endTime: room.endTime, serverNow: Date.now() };
}

function nextMission(missions) {
  return MISSIONS.find((m) => !missions[m.id].done) || null;
}

function spawnPoints(n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * 2.4, z: 15 + Math.sin(a) * 2.4 });
  }
  return pts;
}

function startGame(room) {
  room.phase = 'playing';
  room.startTime = Date.now() + BRIEFING_SECONDS * 1000; // clock starts after the briefing
  room.endTime = room.startTime + ROUND_SECONDS * 1000;
  room.places = 0;
  room.squads = {};
  room.progress = {};
  room.locks = {};
  room.firsts = {}; // missionId -> squad that solved it first
  const players = [...room.players.values()];
  for (const p of players) {
    p.squad = squadOf(room, p);
    if (!room.squads[p.squad]) {
      room.squads[p.squad] = {
        id: p.squad,
        label: room.mode === 'teams' ? `Team ${p.team}` : p.name,
        team: room.mode === 'teams' ? p.team : null,
        members: [],
      };
      room.progress[p.squad] = { missions: freshMissions(), finishedAt: null, place: null, points: 0, wrong: 0 };
    }
    room.squads[p.squad].members.push(p.id);
  }
  const pts = spawnPoints(players.length);
  players.forEach((p, i) => {
    Object.assign(p, { x: pts[i].x, z: pts[i].z, ry: Math.PI, moving: false, status: 'Exploring' });
  });
  io.to(room.code).emit('game:started', {
    ...progressState(room),
    mode: room.mode,
    tasks: publicTasks(),
    players: players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, team: p.team, squad: p.squad, x: p.x, z: p.z, ry: p.ry })),
  });
}

function activeSquads(room) {
  // squads that still have at least one connected player
  return Object.values(room.squads).filter((s) => s.members.some((id) => room.players.has(id)));
}

function leaderboard(room) {
  const rows = Object.values(room.squads).map((s) => {
    const pr = room.progress[s.id];
    const done = MISSIONS.filter((m) => pr.missions[m.id].done).length;
    const lastAt = Math.max(0, ...MISSIONS.map((m) => pr.missions[m.id].at || 0));
    return {
      squad: s.id,
      label: s.label,
      team: s.team,
      names: s.members.map((id) => room.names[id] || '?'),
      done,
      points: pr.points,
      finished: !!pr.finishedAt,
      seconds: pr.finishedAt ? Math.round((pr.finishedAt - room.startTime) / 1000) : null,
      lastAt,
    };
  });
  // ranked by points; ties go to whoever got there first
  rows.sort((a, b) => (b.points - a.points) || (b.done - a.done) || (a.lastAt - b.lastAt));
  rows.forEach((r, i) => (r.place = i + 1));
  return rows;
}

function endGame(room, reason) {
  if (room.phase !== 'playing') return;
  room.phase = 'ended';
  io.to(room.code).emit('game:over', { reason, leaderboard: leaderboard(room), progress: room.progress });
  io.to(room.code).emit('lobby:update', lobbyInfo(room));
}

function checkAllFinished(room) {
  const act = activeSquads(room);
  if (act.length && act.every((s) => room.progress[s.id].finishedAt)) endGame(room, 'all-finished');
}

function removePlayer(socket) {
  const code = socket.data.room;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.data.room = null;
  if (!room) return;
  const p = room.players.get(socket.id);
  room.players.delete(socket.id);
  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }
  if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
  io.to(code).emit('player:left', { id: socket.id, name: p?.name, hostId: room.hostId });
  io.to(code).emit('lobby:update', lobbyInfo(room));
  if (room.phase === 'playing') checkAllFinished(room);
}

// ---------------------------------------------------------------- sockets
io.on('connection', (socket) => {
  socket.on('room:create', (data, cb = () => {}) => {
    removePlayer(socket);
    const code = makeCode();
    const room = { code, hostId: socket.id, players: new Map(), names: {}, phase: 'lobby', mode: 'solo', squads: {}, progress: {}, locks: {}, endTime: 0 };
    rooms.set(code, room);
    joinRoom(socket, room, data);
    cb({ ok: true, code, you: socket.id, lobby: lobbyInfo(room) });
  });

  socket.on('room:join', (data, cb = () => {}) => {
    const code = String(data?.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb({ ok: false, error: 'Room not found. Check the code.' });
    if (room.phase !== 'lobby') return cb({ ok: false, error: 'This game has already started. Wait for the next round.' });
    if (room.players.size >= MAX_PLAYERS) return cb({ ok: false, error: 'This room is full (6 players).' });
    removePlayer(socket);
    joinRoom(socket, room, data);
    cb({ ok: true, code, you: socket.id, lobby: lobbyInfo(room) });
  });

  socket.on('room:leave', () => removePlayer(socket));

  // Host chooses "solo" (everyone for themselves) or "teams".
  socket.on('lobby:mode', (d, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.phase !== 'lobby' || room.hostId !== socket.id) return cb({ ok: false });
    const mode = d?.mode === 'teams' ? 'teams' : 'solo';
    if (mode === 'teams' && room.mode !== 'teams') {
      let i = 0; // balance players across the teams
      for (const p of room.players.values()) p.team = (i++ % TEAM_COUNT) + 1;
    }
    room.mode = mode;
    io.to(room.code).emit('lobby:update', lobbyInfo(room));
    cb({ ok: true });
  });

  // Each player can pick which team to be in.
  socket.on('lobby:team', (d, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.phase !== 'lobby' || room.mode !== 'teams') return cb({ ok: false });
    const team = Number(d?.team);
    if (!(team >= 1 && team <= TEAM_COUNT)) return cb({ ok: false });
    room.players.get(socket.id).team = team;
    io.to(room.code).emit('lobby:update', lobbyInfo(room));
    cb({ ok: true });
  });

  socket.on('game:start', (_d, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room) return cb({ ok: false, error: 'No room' });
    if (room.hostId !== socket.id) return cb({ ok: false, error: 'Only the host can start the game.' });
    if (room.phase === 'playing') return cb({ ok: false, error: 'Already running.' });
    if (room.players.size < MIN_PLAYERS) return cb({ ok: false, error: `Need at least ${MIN_PLAYERS} players.` });
    startGame(room);
    cb({ ok: true });
  });

  socket.on('game:lobby', (_d, cb = () => {}) => {
    // Host sends everyone back to the waiting lobby for another round.
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.id) return cb({ ok: false });
    room.phase = 'lobby';
    io.to(room.code).emit('lobby:reset', lobbyInfo(room));
    cb({ ok: true });
  });

  socket.on('player:move', (d) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.phase !== 'playing') return;
    const p = room.players.get(socket.id);
    if (!p || !d) return;
    const x = Number(d.x), z = Number(d.z), ry = Number(d.ry);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(ry)) return;
    p.x = Math.max(-31, Math.min(49, x));
    p.z = Math.max(-23, Math.min(25, z));
    p.ry = ry;
    p.moving = !!d.moving;
    if (typeof d.status === 'string') p.status = d.status.slice(0, 24);
  });

  socket.on('task:submit', (d, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.phase !== 'playing') return cb({ ok: false, error: 'Game is not running.' });
    const p = room.players.get(socket.id);
    const pr = p && room.progress[p.squad];
    if (!pr) return cb({ ok: false, error: 'Not in this round.' });
    if (Date.now() < room.startTime) return cb({ ok: false, error: 'The round has not started yet.' });
    if (pr.finishedAt) return cb({ ok: false, error: 'You have already deployed!' });
    const id = Number(d?.mission);
    const task = TASKS[id];
    if (!task) return cb({ ok: false, error: 'Unknown mission' });
    if (pr.missions[id].done) return cb({ ok: true, already: true });
    const next = nextMission(pr.missions);
    if (!next || next.id !== id) return cb({ ok: false, error: `Locked. Complete "${next?.title}" first.` });
    const lockKey = p.squad + ':' + id;
    const lockedFor = (room.locks[lockKey] || 0) - Date.now();
    if (lockedFor > 0) return cb({ ok: false, error: `Wrong answer – wait ${Math.ceil(lockedFor / 1000)}s before trying again.`, lockMs: lockedFor });
    if (task.check(d.answer)) {
      pr.missions[id] = { done: true, by: p.name, at: Date.now() };
      const first = !room.firsts[id];
      if (first) room.firsts[id] = p.squad;
      const gained = POINTS.mission + (first ? POINTS.firstBonus : 0);
      pr.points += gained;
      io.to(room.code).emit('mission:update', { ...progressState(room), squad: p.squad, completed: id, by: p.name, gained, first });
      cb({ ok: true, correct: true, gained, first });
    } else {
      room.locks[lockKey] = Date.now() + WRONG_LOCK_SECONDS * 1000;
      const before = pr.points;
      pr.points = Math.max(0, pr.points + POINTS.wrong);
      pr.wrong++;
      io.to(room.code).emit('progress:update', { ...progressState(room), squad: p.squad, lost: before - pr.points, by: p.name });
      cb({ ok: true, correct: false, lockMs: WRONG_LOCK_SECONDS * 1000, lost: before - pr.points });
    }
  });

  socket.on('deploy', (_d, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.phase !== 'playing') return cb({ ok: false, error: 'Game is not running.' });
    const p = room.players.get(socket.id);
    const pr = p && room.progress[p.squad];
    if (!pr) return cb({ ok: false, error: 'Not in this round.' });
    if (Date.now() < room.startTime) return cb({ ok: false, error: 'The round has not started yet.' });
    if (pr.finishedAt) return cb({ ok: true, already: true });
    const pending = MISSIONS.filter((m) => m.id !== 6 && !pr.missions[m.id].done);
    if (pending.length) return cb({ ok: false, error: `Finish "${pending[0].title}" first.` });
    const squad = room.squads[p.squad];
    const outside = squad.members.map((id) => room.players.get(id)).filter((m) => m && !inCommandCentre(m.x, m.z)).map((m) => m.name);
    if (outside.length) return cb({ ok: false, error: `Your whole team must be in the Command Centre. Waiting for: ${outside.join(', ')}` });
    pr.missions[6] = { done: true, by: p.name, at: Date.now() };
    pr.finishedAt = Date.now();
    pr.place = ++room.places;
    const secondsLeft = Math.max(0, Math.floor((room.endTime - Date.now()) / 1000));
    const gained = POINTS.deploy + secondsLeft * POINTS.perSecondLeft;
    pr.points += gained;
    io.to(room.code).emit('mission:update', { ...progressState(room), squad: p.squad, completed: 6, by: p.name, gained, secondsLeft });
    io.to(room.code).emit('squad:finished', {
      squad: p.squad, label: squad.label, place: pr.place, points: pr.points, gained, secondsLeft,
      seconds: Math.round((pr.finishedAt - room.startTime) / 1000), leaderboard: leaderboard(room),
    });
    cb({ ok: true });
    checkAllFinished(room);
  });

  socket.on('chat:emote', (d) => {
    const room = rooms.get(socket.data.room);
    if (!room) return;
    const emote = ['👍', '👋', '❓', '🎉', '🏃'].includes(d?.emote) ? d.emote : null;
    if (emote) io.to(room.code).emit('chat:emote', { id: socket.id, emote });
  });

  socket.on('disconnect', () => removePlayer(socket));
});

function joinRoom(socket, room, data) {
  const avatar = cleanAvatar(data?.avatar);
  // keep colours unique inside a room so players can tell each other apart
  const taken = new Set([...room.players.values()].map((p) => p.avatar.color));
  if (taken.has(avatar.color)) avatar.color = AVATAR_COLORS.findIndex((_, i) => !taken.has(i));
  const player = {
    id: socket.id,
    name: cleanName(data?.name),
    avatar,
    team: room.mode === 'teams' ? smallestTeam(room, socket.id) : null,
    x: 0, z: 15, ry: Math.PI, moving: false, status: 'In lobby',
  };
  room.players.set(socket.id, player);
  room.names[socket.id] = player.name;
  socket.data.room = room.code;
  socket.join(room.code);
  io.to(room.code).emit('lobby:update', lobbyInfo(room));
}

// ---------------------------------------------------------------- game loop
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase !== 'playing') continue;
    if (now >= room.endTime) {
      endGame(room, 'timeout');
      continue;
    }
    const players = [];
    for (const p of room.players.values()) {
      const r = roomAt(p.x, p.z);
      players.push([p.id, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), p.moving ? 1 : 0, p.status, r ? r.id : '']);
    }
    io.to(room.code).volatile.emit('state', players);
  }
}, TICK_MS);

server.listen(PORT, () => {
  console.log(`\n  BECOME AN FDE server running on port ${PORT}`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const ip of lanIps()) console.log(`  Network: http://${ip}:${PORT}`);
  console.log(`  Minimum players to start: ${MIN_PLAYERS} · Round: ${ROUND_SECONDS}s\n`);
});
