import * as THREE from 'three';
import { ROOMS, MISSIONS, AVATAR_COLORS, AVATAR_ACCESSORIES, TEAM_COLORS, POINTS, roomAt, inCommandCentre, GAME_SECONDS } from './map-data.js';
import { buildCharacter, animateCharacter, jump, makeTextSprite } from './character.js';
import { buildWorld, resolveCollisions } from './world.js';
import { renderTask, renderDeploy } from './tasks.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isTouch = 'ontouchstart' in window || matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const params = new URLSearchParams(location.search);

window.__fdeLoaded = true;
// eslint-disable-next-line no-undef
const socket = typeof io !== 'undefined' ? io({ transports: ['websocket', 'polling'] }) : { connected: false, on() {}, emit() {}, connect() {} };

const S = {
  mode: 'create', // or 'join'
  me: null,
  code: null,
  lobby: null,
  avatar: { color: Math.floor(Math.random() * 6), acc: Math.floor(Math.random() * 6) },
  name: localStorage.getItem('fde-name') || '',
  phase: 'menu', // menu | lobby | playing | ended
  missions: {}, // MY squad's missions (my own in solo mode, my team's in team mode)
  progress: {}, // squadId -> { missions, finishedAt, place }
  squads: {}, // squadId -> { id, label, team, members }
  mySquad: null,
  mode: 'solo',
  tasks: {},
  endTime: 0,
  clockOffset: 0,
  players: new Map(), // id -> {id,name,avatar,mesh,label,target,moving,status,room}
  taskOpen: null,
  lastResult: null,
};

// ================================================================== screens
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
}
document.querySelectorAll('[data-back]').forEach((b) => (b.onclick = () => show(b.dataset.back)));

$('#btn-create').onclick = () => openSetup('create');
$('#btn-join').onclick = () => openSetup('join');

function openSetup(mode, code = '') {
  S.mode = mode;
  $('#setup-title').textContent = mode === 'create' ? 'Create a room' : 'Join a room';
  $('#code-label').style.display = mode === 'join' ? '' : 'none';
  $('#btn-setup-go').textContent = mode === 'create' ? 'Create Room' : 'Join Room';
  $('#inp-name').value = S.name;
  if (code) $('#inp-code').value = code;
  $('#setup-error').textContent = '';
  show('setup');
  startPreview();
  setTimeout(() => (mode === 'join' && !$('#inp-code').value ? $('#inp-code') : $('#inp-name')).focus(), 50);
}

// avatar pickers
const pickColor = $('#pick-color');
AVATAR_COLORS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.style.background = c;
  b.setAttribute('aria-label', 'Colour ' + (i + 1));
  b.onclick = () => { S.avatar.color = i; refreshPickers(); rebuildPreview(); };
  pickColor.append(b);
});
const pickAcc = $('#pick-acc');
AVATAR_ACCESSORIES.forEach((a, i) => {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = a;
  b.onclick = () => { S.avatar.acc = i; refreshPickers(); rebuildPreview(); };
  pickAcc.append(b);
});
function refreshPickers() {
  [...pickColor.children].forEach((b, i) => b.classList.toggle('sel', i === S.avatar.color));
  [...pickAcc.children].forEach((b, i) => b.classList.toggle('sel', i === S.avatar.acc));
}
refreshPickers();

// rotating 3D avatar preview
let preview = null;
function startPreview() {
  if (preview) return;
  const canvas = $('#avatar-preview');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9c4ff', 1.6));
  const dl = new THREE.DirectionalLight('#ffffff', 1.6);
  dl.position.set(2, 4, 3);
  scene.add(dl);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  cam.position.set(0, 1.6, 5.4);
  cam.lookAt(0, 1.2, 0);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.12, 32), new THREE.MeshToonMaterial({ color: '#ffffff' }));
  pad.position.y = -0.06;
  scene.add(pad);
  preview = { renderer, scene, cam, ch: null, t: 0 };
  rebuildPreview();
  const loop = () => {
    if (!$('#screen-setup').classList.contains('active')) { preview.running = false; return; }
    preview.running = true;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) renderer.setSize(w, h, false);
    preview.t += 0.016;
    if (preview.ch) { preview.ch.rotation.y = Math.sin(preview.t * 0.8) * 0.7; animateCharacter(preview.ch, 0.016, 0); }
    renderer.render(scene, cam);
    requestAnimationFrame(loop);
  };
  preview.loop = loop;
  loop();
}
function rebuildPreview() {
  if (!preview) return;
  if (preview.ch) preview.scene.remove(preview.ch);
  preview.ch = buildCharacter(S.avatar);
  preview.scene.add(preview.ch);
  if (!preview.running && preview.loop) preview.loop();
}

$('#inp-code').addEventListener('input', (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')));
$('#inp-name').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btn-setup-go').click());
$('#inp-code').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btn-setup-go').click());

$('#btn-setup-go').onclick = () => {
  const name = $('#inp-name').value.trim();
  if (!name) { $('#setup-error').textContent = 'Please enter your name.'; return; }
  S.name = name;
  localStorage.setItem('fde-name', name);
  const payload = { name, avatar: S.avatar };
  const btn = $('#btn-setup-go');
  if (!socket.connected) {
    $('#setup-error').textContent = 'Cannot reach the game server. Open the game through its server link (npm start or your Render link) – not Vercel, Live Server or a double-clicked file.';
    socket.connect();
    return;
  }
  btn.disabled = true;
  $('#setup-error').textContent = 'Connecting…';
  let answered = false;
  setTimeout(() => {
    if (answered) return;
    btn.disabled = false;
    $('#setup-error').textContent = 'The game server did not answer. Check your internet connection and try again.';
  }, 8000);
  const done = (res) => {
    answered = true;
    btn.disabled = false;
    $('#setup-error').textContent = '';
    if (!res?.ok) { $('#setup-error').textContent = res?.error || 'Could not connect to the server.'; return; }
    S.me = res.you;
    S.code = res.code;
    enterLobby(res.lobby);
  };
  if (S.mode === 'create') socket.emit('room:create', payload, done);
  else {
    const code = $('#inp-code').value.trim();
    if (code.length !== 4) { btn.disabled = false; $('#setup-error').textContent = 'Enter the 4-character room code.'; return; }
    socket.emit('room:join', { ...payload, code }, done);
  }
};

// ================================================================== lobby
async function enterLobby(lobby) {
  S.phase = 'lobby';
  hideGame();
  show('lobby');
  renderLobby(lobby);
  $('#lobby-code').textContent = S.code;
  let base = location.origin;
  let hint = '';
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    try {
      const info = await (await fetch('/api/info')).json();
      if (info.lanIps?.length) { base = `${location.protocol}//${info.lanIps[0]}:${location.port || info.port}`; hint = 'Players must be on the same Wi-Fi network as this computer.'; }
    } catch { /* ignore */ }
  }
  const url = `${base}/?room=${S.code}`;
  $('#lobby-url').textContent = url;
  $('#lobby-url-hint').textContent = hint || 'Scan the QR code or open the link, then enter your name.';
  try {
    const { dataUrl } = await (await fetch('/api/qr?url=' + encodeURIComponent(url))).json();
    $('#lobby-qr').src = dataUrl;
  } catch { /* ignore */ }
}

function renderLobby(lobby) {
  S.lobby = lobby;
  const ul = $('#lobby-players');
  ul.innerHTML = '';
  for (const p of lobby.players) {
    const li = document.createElement('li');
    const teamTag = lobby.mode === 'teams' && p.team ? `<span class="team-tag" style="background:${TEAM_COLORS[p.team - 1]}">TEAM ${p.team}</span>` : '';
    li.innerHTML = `<span class="dot" style="background:${AVATAR_COLORS[p.avatar.color]}"></span>
      <span>${esc(p.name)} <span class="you">${p.id === S.me ? '(you)' : ''}</span><br><small style="color:#889">${AVATAR_ACCESSORIES[p.avatar.acc]}</small></span>
      <span class="tags">${teamTag}${p.id === lobby.hostId ? '<span class="tag">HOST</span>' : ''}</span>`;
    ul.append(li);
  }
  for (let i = lobby.players.length; i < lobby.maxPlayers; i++) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = i < lobby.minPlayers ? 'Waiting for an engineer… (needed)' : 'Open slot';
    ul.append(li);
  }
  $('#lobby-count').textContent = `${lobby.players.length}/${lobby.maxPlayers}`;
  const isHost = lobby.hostId === S.me;
  // game mode (only the host can change it) + team picker
  document.querySelectorAll('.mode-btn').forEach((b) => {
    b.classList.toggle('sel', b.dataset.mode === lobby.mode);
    b.disabled = !isHost;
  });
  $('#team-row').classList.toggle('hidden', lobby.mode !== 'teams');
  const mine = lobby.players.find((p) => p.id === S.me);
  document.querySelectorAll('.team-btn').forEach((b) => {
    b.style.background = TEAM_COLORS[b.dataset.team - 1];
    b.classList.toggle('sel', mine && Number(b.dataset.team) === mine.team);
  });
  const enough = lobby.players.length >= lobby.minPlayers;
  $('#btn-start').style.display = isHost ? '' : 'none';
  $('#btn-start').disabled = !enough;
  $('#lobby-status').textContent = isHost
    ? (enough ? 'Everyone in? Choose the mode and press Start!' : `Need at least ${lobby.minPlayers} players to start.`)
    : 'Waiting for the host to start the game…';
}
document.querySelectorAll('.mode-btn').forEach((b) => (b.onclick = () => socket.emit('lobby:mode', { mode: b.dataset.mode }, () => {})));
document.querySelectorAll('.team-btn').forEach((b) => (b.onclick = () => socket.emit('lobby:team', { team: Number(b.dataset.team) }, () => {})));

socket.on('lobby:update', (lobby) => {
  if (S.phase === 'lobby') renderLobby(lobby);
  else S.lobby = lobby;
});
socket.on('lobby:reset', (lobby) => {
  $('#result-overlay').classList.add('hidden');
  enterLobby(lobby);
});

$('#btn-start').onclick = () => {
  $('#lobby-error').textContent = '';
  socket.emit('game:start', {}, (res) => { if (!res.ok) $('#lobby-error').textContent = res.error; });
};
$('#btn-leave').onclick = leaveToMenu;
function leaveToMenu() {
  socket.emit('room:leave');
  S.phase = 'menu';
  S.code = null;
  hideGame();
  $('#result-overlay').classList.add('hidden');
  history.replaceState(null, '', '/');
  show('welcome');
}

socket.on('disconnect', () => {
  if (S.phase !== 'menu') toast('Connection lost – trying to reconnect…', 'bad');
});
socket.on('connect', () => {
  if (S.phase !== 'menu' && S.code) {
    // The server forgot us when we disconnected; go back to the menu cleanly.
    toast('Reconnected. Please join the room again.', 'info');
    leaveToMenu();
  }
});

// ================================================================== 3D game
let G = null; // renderer, scene, world...

function initGame() {
  if (G) return G;
  const root = $('#game-root');
  const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !isTouch;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  root.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bfe6ff');
  scene.fog = new THREE.Fog('#bfe6ff', 45, 90);
  scene.add(new THREE.HemisphereLight('#ffffff', '#a6b4e0', 1.5));
  const sun = new THREE.DirectionalLight('#fff4e0', 1.5);
  sun.position.set(20, 40, 18);
  sun.castShadow = !isTouch;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 35, bottom: -35, near: 1, far: 120 });
  sun.target.position.set(9, 0, 1);
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
  const world = buildWorld(scene, { lowQuality: isTouch });

  const fit = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 0.8 ? 70 : 55; // wider view on phones held upright
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', fit);
  fit();

  G = { renderer, scene, camera, world, clock: new THREE.Clock(), yaw: 0, pitch: 0.85, dist: isTouch ? 13 : 11, me: null, running: false, sendAcc: 0, lastSent: '' };
  setupInput();
  requestAnimationFrame(frame);
  return G;
}

function hideGame() {
  $('#hud').classList.add('hidden');
  $('#briefing').classList.add('hidden');
  $('#task-overlay').classList.add('hidden');
  S.taskOpen = null;
  if (G) G.running = false;
  $('#game-root').style.visibility = 'hidden';
}

socket.on('game:started', async (data) => {
  $('#loading').classList.remove('hidden');
  try { await document.fonts.ready; } catch { /* ignore */ }
  initGame();
  $('#loading').classList.add('hidden');
  S.phase = 'playing';
  S.tasks = data.tasks;
  S.mode = data.mode;
  S.mySquad = data.players.find((p) => p.id === S.me)?.squad;
  S.finished = false;
  applyMissionState(data);
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $('#result-overlay').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  $('#game-root').style.visibility = 'visible';

  // reset players
  for (const p of S.players.values()) G.scene.remove(p.mesh);
  S.players.clear();
  for (const p of data.players) addPlayer(p);
  G.me = S.players.get(S.me);
  G.yaw = 0;
  G.running = true;
  G.clock.getDelta();
  openBriefing(true);
  const myTeam = S.squads[S.mySquad];
  toast(S.mode === 'teams'
    ? `You are in <b>${esc(myTeam.label)}</b>. Your team shares missions – race the other teams! Start in the Client Meeting Room.`
    : 'Every player for themselves! Solve your own missions – start in the Client Meeting Room.', 'info');
  renderHudPlayers();
});

function addPlayer(p) {
  const mesh = buildCharacter(p.avatar);
  mesh.position.set(p.x, 0, p.z);
  mesh.rotation.y = p.ry;
  const teamBg = S.mode === 'teams' && p.team ? TEAM_COLORS[p.team - 1] : null;
  const text = (S.mode === 'teams' && p.team ? `T${p.team} · ` : '') + p.name + (p.id === S.me ? ' (you)' : '');
  const label = makeTextSprite(text, { bg: teamBg || (p.id === S.me ? 'rgba(255,92,138,0.92)' : 'rgba(27,31,59,0.82)'), scale: 0.0075 });
  label.position.y = 2.95;
  mesh.add(label);
  G.scene.add(mesh);
  const rec = { ...p, mesh, label, target: { x: p.x, z: p.z, ry: p.ry }, moving: false, speed: 0, status: 'Exploring', room: 'lobby' };
  S.players.set(p.id, rec);
  return rec;
}

socket.on('state', (list) => {
  if (S.phase !== 'playing' || !G) return;
  for (const [id, x, z, ry, moving, status, room] of list) {
    const p = S.players.get(id);
    if (!p) continue;
    p.status = status;
    p.room = room;
    if (id === S.me) continue;
    p.target.x = x; p.target.z = z; p.target.ry = ry;
    p.moving = !!moving;
  }
});

socket.on('player:left', ({ id, name }) => {
  const p = S.players.get(id);
  if (p && G) { G.scene.remove(p.mesh); S.players.delete(id); }
  if (name && S.phase !== 'menu') toast(`${name} left the game`, 'bad');
  renderHudPlayers();
});

socket.on('chat:emote', ({ id, emote }) => {
  const p = S.players.get(id);
  if (!p || !G) return;
  const s = makeTextSprite(emote, { bg: 'rgba(255,255,255,0.95)', fg: '#1b1f3b', size: 64, scale: 0.009 });
  s.position.y = 3.8;
  p.mesh.add(s);
  setTimeout(() => p.mesh.remove(s), 2200);
});

// ------------------------------------------------------------------ missions
function applyMissionState(data) {
  S.progress = data.progress;
  S.squads = data.squads;
  S.missions = S.progress[S.mySquad]?.missions || S.missions;
  S.endTime = data.endTime;
  if (data.startTime) S.startTime = data.startTime;
  S.clockOffset = data.serverNow - Date.now();
  const doneCount = MISSIONS.filter((m) => S.missions[m.id].done).length;
  $('#hud-progress').style.width = (doneCount / MISSIONS.length) * 100 + '%';
  const myPoints = S.progress[S.mySquad]?.points || 0;
  $('#hud-progress-text').innerHTML = `${S.mode === 'teams' ? 'Team' : 'You'}: ${doneCount}/${MISSIONS.length} · <b class="score">⭐ ${myPoints} pts</b>`;
  const next = MISSIONS.find((m) => !S.missions[m.id].done);
  const allButDeploy = MISSIONS.filter((m) => m.id < 6).every((m) => S.missions[m.id].done);
  if (next) {
    const roomName = ROOMS.find((r) => r.id === next.room).name;
    $('#hud-mission').textContent = `Mission ${next.id}: ${next.title}`;
    const prevObj = $('#hud-objective').innerHTML;
    $('#hud-objective').innerHTML = allButDeploy
      ? (S.mode === 'teams' ? '🚀 Your whole team must reach the <b>Command Centre</b> and press DEPLOY!' : '🚀 Go to the <b>Command Centre</b> and press DEPLOY SOLUTION!')
      : `🎯 Mission ${next.id}: <b>${next.title}</b><br><small style="font-size:.75em">Go to the ${roomName}</small>`;
    if (prevObj !== $('#hud-objective').innerHTML) { const o = $('#hud-objective'); o.classList.remove('pop'); void o.offsetWidth; o.classList.add('pop'); }
  } else {
    $('#hud-mission').textContent = 'Deployed!';
    $('#hud-objective').innerHTML = '🏁 Deployed! Waiting for the others to finish…';
  }
  if (G) {
    for (const m of MISSIONS) {
      const st = S.missions[m.id].done ? 'done' : next && next.id === m.id ? 'active' : 'locked';
      G.world.stations[m.id].setState(st);
    }
    // the Command Centre opens only for players whose own squad restored the server
    G.world.commandDoor.setOpen(S.missions[5]?.done);
  }
}

function squadName(id) {
  const s = S.squads[id];
  if (!s) return 'Someone';
  return S.mode === 'teams' ? s.label : s.label;
}

socket.on('mission:update', (data) => {
  applyMissionState(data);
  const m = MISSIONS.find((x) => x.id === data.completed);
  if (!m) return;
  if (data.squad !== S.mySquad) {
    // someone else's progress: a small heads-up only, it does not count for you
    if (m.id < 6) toast(`${S.mode === 'teams' ? esc(squadName(data.squad)) : esc(data.by)} finished Mission ${m.id}`, 'info');
    return;
  }
  toast(`✅ ${data.by === S.name ? 'You' : esc(data.by)} completed Mission ${m.id}: ${m.title}!`);
  if (data.gained) {
    const extra = m.id === 6 ? ` (deploy ${POINTS.deploy} + ${data.secondsLeft}s time bonus)` : data.first ? ` (incl. +${POINTS.firstBonus} for being FIRST!)` : '';
    toast(`⭐ +${data.gained} points${extra}`, 'gold');
    floatPoints(`+${data.gained}`);
  }
  confetti(m.id === 6 ? 160 : 60);
  if (m.id === 5) setTimeout(() => toast('🔓 The Command Centre is now OPEN for you!', 'info'), 600);
  if (S.taskOpen === m.id) {
    const fb = $('#task-feedback');
    fb.className = 'task-feedback good';
    fb.textContent = data.by === S.name ? 'Correct! Mission complete 🎉' : `Solved by your teammate ${data.by}! 🎉`;
    $('#task-submit').disabled = true;
    setTimeout(() => { if (S.taskOpen === m.id) closeTask(); }, 1500);
  }
});

function fmtTime(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'); }

function renderLeaderboard(rows) {
  $('#result-list').innerHTML = rows.map((r) => {
    const who = S.mode === 'teams' ? `${esc(r.label)} <small>(${r.names.map(esc).join(', ')})</small>` : esc(r.label);
    const res = r.finished ? `deployed in ${fmtTime(r.seconds)}` : `${r.done}/6 missions`;
    const medal = ['🥇', '🥈', '🥉'][r.place - 1] || `${r.place}.`;
    return `<li class="${r.finished ? 'ok' : ''} ${r.squad === S.mySquad ? 'me' : ''}"><span class="place">${medal}</span>${who} <small>– ${res}</small><span class="pts">${r.points} pts</span></li>`;
  }).join('');
}

socket.on('progress:update', (data) => {
  applyMissionState(data);
  if (data.squad === S.mySquad && data.lost) {
    toast(`❌ Wrong answer${data.by === S.name ? '' : ' by ' + esc(data.by)}: −${data.lost} points`, 'bad');
    floatPoints(`−${data.lost}`, true);
  }
});

function floatPoints(text, bad) {
  const el = document.createElement('div');
  el.className = 'float-points' + (bad ? ' bad' : '');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 1600);
}

socket.on('squad:finished', (d) => {
  if (d.squad !== S.mySquad) {
    toast(`🏁 ${esc(d.label)} deployed the solution – ${ordinal(d.place)} place!`, 'info');
    return;
  }
  // we finished while others are still playing
  S.finished = true;
  closeTask();
  const card = $('#result-card');
  card.className = 'result-card win';
  const rank = d.leaderboard.find((r) => r.squad === S.mySquad)?.place || d.place;
  $('#result-icon').textContent = '🚀';
  $('#result-title').textContent = 'MISSION SUCCESSFUL!';
  $('#result-text').innerHTML = `Congratulations! You successfully solved the client's problems and deployed the solution in ${fmtTime(d.seconds)} (${ordinal(d.place)} to deploy).<br><b class="score-big">⭐ ${d.points} points</b> – currently ${ordinal(rank)} on the leaderboard.`;
  renderLeaderboard(d.leaderboard);
  $('#result-watch-row').classList.remove('hidden');
  $('#result-final-row').classList.add('hidden');
  $('#result-hint').textContent = 'Other players are still playing. The final results appear when everyone finishes or time runs out.';
  $('#result-overlay').classList.remove('hidden');
  confetti(220);
});
$('#btn-watch').onclick = () => $('#result-overlay').classList.add('hidden');

socket.on('game:over', (res) => {
  S.phase = 'ended';
  $('#briefing').classList.add('hidden');
  closeTask();
  const rows = res.leaderboard;
  const mine = rows.find((r) => r.squad === S.mySquad);
  const won = mine?.finished;
  if (res.progress?.[S.mySquad]) S.missions = res.progress[S.mySquad].missions;
  const card = $('#result-card');
  card.className = 'result-card ' + (won ? 'win' : 'lose');
  $('#result-icon').textContent = ['🥇', '🥈', '🥉'][mine.place - 1] || (won ? '🚀' : '⏰');
  $('#result-title').textContent = won ? 'MISSION SUCCESSFUL!' : 'MISSION FAILED!';
  $('#result-text').innerHTML = (won
    ? `Congratulations! You successfully solved the client's problems and deployed the solution in ${fmtTime(mine.seconds)}.`
    : 'The client is still waiting. Your team ran out of time.') + `<br><b class="score-big">⭐ ${mine.points} points – ${ordinal(mine.place)} place</b>`;
  renderLeaderboard(rows);
  const isHost = S.lobby?.hostId === S.me;
  $('#result-watch-row').classList.add('hidden');
  $('#result-final-row').classList.remove('hidden');
  $('#btn-again').disabled = !isHost;
  $('#result-hint').textContent = 'Final results. ' + (isHost ? 'Play Again takes everyone back to the waiting lobby.' : 'Waiting for the host to start another round…');
  $('#result-overlay').classList.remove('hidden');
  if (won && !S.finished) confetti(220);
});

$('#btn-again').onclick = () => socket.emit('game:lobby', {}, () => {});
$('#btn-home').onclick = leaveToMenu;

// ------------------------------------------------------------------ briefing ("how to play")
const serverNow = () => Date.now() + S.clockOffset;
const roundStarted = () => serverNow() >= (S.startTime || 0);
let briefTimer = null;
function openBriefing(countdown) {
  $('#brief-mode').textContent = S.mode === 'teams' ? `TEAMS MODE · YOU ARE IN ${(S.squads[S.mySquad]?.label || '').toUpperCase()}` : 'EVERY PLAYER FOR THEMSELVES';
  $('#brief-goal').textContent = S.mode === 'teams'
    ? 'Your team shares missions. Solve the 5 missions in order, then your WHOLE team meets in the Command Centre to press DEPLOY SOLUTION. Most points wins!'
    : 'Solve your own 5 missions in order, then reach the Command Centre and press DEPLOY SOLUTION. Other players’ missions do not count for you. Most points wins!';
  $('#brief-controls').innerHTML = (isTouch
    ? ['🕹️ Joystick: move', '👆 Drag screen: look around', 'USE: open a mission', '⤒ Jump']
    : ['W A S D: move', 'Mouse drag: look around', 'E: open a mission', 'Space: jump']).map((t) => `<span>${t}</span>`).join('');
  $('#briefing').classList.remove('hidden');
  clearInterval(briefTimer);
  const cnt = $('#brief-count');
  const tick = () => {
    const left = Math.ceil(((S.startTime || 0) - serverNow()) / 1000);
    if (left > 0) {
      cnt.className = 'brief-count'; cnt.textContent = left;
      $('#brief-close').textContent = 'Got it – waiting for start…';
      $('#brief-hint').textContent = 'The clock starts for everyone when the countdown ends.';
    } else {
      cnt.className = 'brief-count go'; cnt.textContent = 'GO!';
      $('#brief-close').textContent = 'Close';
      $('#brief-hint').textContent = 'Press ? (top right) any time to see this again.';
      clearInterval(briefTimer);
      if (countdown) { setTimeout(() => $('#briefing').classList.add('hidden'), 700); toast('⏱️ GO! The clock is running.', 'info'); }
    }
  };
  tick();
  briefTimer = setInterval(tick, 250);
}
$('#brief-close').onclick = () => $('#briefing').classList.add('hidden');
$('#btn-help').onclick = () => openBriefing(false);

// ------------------------------------------------------------------ task panel
let getAnswer = null;
function openTask(m) {
  S.taskOpen = m.id;
  $('#task-kicker').textContent = m.id === 6 ? 'FINAL MISSION' : `MISSION ${m.id} · ${ROOMS.find((r) => r.id === m.room).name.toUpperCase()}`;
  $('#task-title').textContent = m.title;
  const fb = $('#task-feedback');
  fb.textContent = '';
  fb.className = 'task-feedback';
  const body = $('#task-body');
  const submit = $('#task-submit');
  submit.disabled = false;
  if (m.id === 6) {
    submit.style.display = 'none';
    const dep = renderDeploy(body, { missions: S.missions, MISSIONS, presence: presence() });
    S.deployUi = dep;
    dep.btn.onclick = () => {
      dep.btn.disabled = true;
      socket.emit('deploy', {}, (res) => {
        if (!res.ok) { fb.className = 'task-feedback bad'; fb.textContent = res.error; dep.btn.disabled = false; }
      });
    };
  } else {
    submit.style.display = '';
    getAnswer = renderTask(body, S.tasks[m.id]);
  }
  $('#task-overlay').classList.remove('hidden');
  S.taskOpenedAt = performance.now();
  sendMove(true);
}
function closeTask() {
  S.taskOpen = null;
  S.deployUi = null;
  $('#task-overlay').classList.add('hidden');
  sendMove(true);
}
$('#task-close').onclick = closeTask;
// ignore stray taps in the first moments after a panel opens
$('#task-overlay').addEventListener('click', (e) => {
  if (performance.now() - (S.taskOpenedAt || 0) < 400) { e.stopPropagation(); e.preventDefault(); }
}, true);
$('#task-submit').onclick = () => {
  const id = S.taskOpen;
  if (!id || !getAnswer) return;
  const answer = getAnswer();
  const fb = $('#task-feedback');
  const submit = $('#task-submit');
  submit.disabled = true;
  socket.emit('task:submit', { mission: id, answer }, (res) => {
    if (!res.ok) {
      fb.className = 'task-feedback bad'; fb.textContent = res.error;
      setTimeout(() => { submit.disabled = false; }, res.lockMs || 0);
      return;
    }
    if (res.correct || res.already) {
      if (getAnswer.onSuccess) getAnswer.onSuccess();
    } else {
      // wrong: this mission is locked for a few seconds
      fb.className = 'task-feedback bad';
      let left = Math.ceil(res.lockMs / 1000);
      const tick = () => {
        if (S.taskOpen !== id) return;
        if (left <= 0) { fb.textContent = 'Not quite – check again and resubmit.'; submit.disabled = false; return; }
        fb.textContent = `Not quite! Locked for ${left}s…`;
        left--;
        setTimeout(tick, 1000);
      };
      tick();
    }
  });
};

function presence() {
  return [...S.players.values()].filter((p) => p.squad === S.mySquad).map((p) => ({ name: p.name, inside: p.id === S.me && G?.me ? inCommandCentre(G.me.mesh.position.x, G.me.mesh.position.z) : p.room === 'command' && inCommandCentre(p.target.x, p.target.z) }));
}

// ------------------------------------------------------------------ input
const keys = new Set();
const joy = { x: 0, y: 0 };
function setupInput() {
  addEventListener('keydown', (e) => {
    if (S.phase !== 'playing' || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (S.taskOpen) { if (k === 'escape') closeTask(); return; }
    keys.add(k);
    if (k === 'e') tryInteract();
    if (k === ' ') { e.preventDefault(); if (G.me) jump(G.me.mesh); }
    const em = { 1: '👋', 2: '👍', 3: '❓', 4: '🏃' }[k];
    if (em) socket.emit('chat:emote', { emote: em });
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // camera drag (mouse + touch outside the joystick)
  const canvas = G.renderer.domElement;
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    G.yaw -= (e.clientX - drag.x) * 0.006;
    G.pitch = Math.max(0.45, Math.min(1.35, G.pitch + (e.clientY - drag.y) * 0.004));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const endDrag = () => (drag = null);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => { G.dist = Math.max(6, Math.min(18, G.dist + e.deltaY * 0.01)); }, { passive: true });

  // joystick
  const pad = $('#joystick'), knob = $('#joystick-knob');
  let jid = null;
  const setJoy = (e) => {
    const r = pad.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const max = r.width / 2 - 10, len = Math.hypot(dx, dy);
    if (len > max) { dx *= max / len; dy *= max / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy.x = dx / max; joy.y = -dy / max;
  };
  pad.addEventListener('pointerdown', (e) => { jid = e.pointerId; pad.setPointerCapture(e.pointerId); setJoy(e); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === jid) setJoy(e); });
  const endJoy = () => { jid = null; joy.x = joy.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerup', endJoy);
  pad.addEventListener('pointercancel', endJoy);
  // 'click' (not pointerdown) so the same tap can't also hit an answer in the panel that opens
  $('#btn-interact').addEventListener('click', (e) => { e.preventDefault(); tryInteract(); });
  $('#btn-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); if (G.me) jump(G.me.mesh); });
  document.querySelectorAll('[data-emote]').forEach((b) => (b.onclick = () => socket.emit('chat:emote', { emote: b.dataset.emote })));
}

let nearStation = null;
function tryInteract() {
  if (!nearStation || S.taskOpen) return;
  if (!roundStarted()) { toast('Wait for the countdown to finish!', 'info'); return; }
  const m = nearStation.mission;
  if (nearStation.state === 'locked') {
    const next = MISSIONS.find((x) => !S.missions[x.id].done);
    toast(`🔒 Locked. First complete Mission ${next.id}: ${next.title}.`, 'bad');
    return;
  }
  if (nearStation.state === 'done') { toast(S.missions[m.id].by === S.name ? 'You already solved this ✅' : `Already solved by your teammate ${S.missions[m.id].by} ✅`, 'info'); return; }
  openTask(m);
}

// ------------------------------------------------------------------ loop
const tmp = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  if (!G || !G.running) return;
  const dt = Math.min(0.25, G.clock.getDelta());
  const t = G.clock.elapsedTime;
  G.frames = (G.frames || 0) + 1;

  // local movement
  const me = G.me;
  if (me) {
    let ix = 0, iy = 0;
    if (!S.taskOpen && roundStarted()) {
      if (keys.has('w') || keys.has('arrowup')) iy += 1;
      if (keys.has('s') || keys.has('arrowdown')) iy -= 1;
      if (keys.has('a')) ix -= 1;
      if (keys.has('d')) ix += 1;
      if (keys.has('arrowleft')) G.yaw += dt * 2.2;
      if (keys.has('arrowright')) G.yaw -= dt * 2.2;
      ix += joy.x; iy += joy.y;
    }
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    const speed = 6.2;
    const fwd = { x: -Math.sin(G.yaw), z: -Math.cos(G.yaw) };
    const right = { x: Math.cos(G.yaw), z: -Math.sin(G.yaw) };
    const vx = (fwd.x * iy + right.x * ix) * speed;
    const vz = (fwd.z * iy + right.z * ix) * speed;
    const pos = me.mesh.position;
    const moving = Math.hypot(vx, vz) > 0.1;
    if (moving) {
      // small sub-steps so slow devices (low FPS) still collide correctly
      const steps = Math.ceil(dt / 0.03);
      const p = { x: pos.x, z: pos.z };
      for (let i = 0; i < steps; i++) {
        p.x += (vx * dt) / steps; p.z += (vz * dt) / steps;
        resolveCollisions(p, 0.45, G.world.colliders);
      }
      pos.x = p.x; pos.z = p.z;
      const targetRy = Math.atan2(vx, vz);
      me.mesh.rotation.y = lerpAngle(me.mesh.rotation.y, targetRy, 1 - Math.exp(-14 * dt));
    }
    me.moving = moving;
    animateCharacter(me.mesh, dt, moving ? Math.min(1, len) : 0);

    // camera follow
    const camTarget = tmp.set(pos.x, 1.4, pos.z);
    const cx = camTarget.x + Math.sin(G.yaw) * Math.cos(G.pitch) * G.dist;
    const cz = camTarget.z + Math.cos(G.yaw) * Math.cos(G.pitch) * G.dist;
    const cy = camTarget.y + Math.sin(G.pitch) * G.dist;
    G.camera.position.lerp(new THREE.Vector3(cx, cy, cz), 1 - Math.exp(-10 * dt));
    G.camera.lookAt(camTarget);

    G.sendAcc += dt;
    if (G.sendAcc > 0.066) { G.sendAcc = 0; sendMove(false); }

    // nearest station
    nearStation = null;
    let best = 2.6;
    for (const st of Object.values(G.world.stations)) {
      const d = Math.hypot(st.group.position.x - pos.x, st.group.position.z - pos.z);
      if (d < best) { best = d; nearStation = st; }
    }
    updatePrompt();
  }

  // remote players: smooth interpolation
  for (const p of S.players.values()) {
    if (p.id === S.me) continue;
    const pos = p.mesh.position;
    const k = 1 - Math.exp(-12 * dt);
    const dx = p.target.x - pos.x, dz = p.target.z - pos.z;
    if (Math.hypot(dx, dz) > 8) { pos.x = p.target.x; pos.z = p.target.z; }
    else { pos.x += dx * k; pos.z += dz * k; }
    p.mesh.rotation.y = lerpAngle(p.mesh.rotation.y, p.target.ry, k);
    animateCharacter(p.mesh, dt, p.moving ? 1 : 0);
  }

  for (const fn of G.world.animated) fn(t, dt);

  // HUD
  const left = Math.max(0, (S.endTime - Math.max(serverNow(), S.startTime || 0)) / 1000);
  const timer = $('#hud-timer');
  if (S.phase === 'playing') {
    timer.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    timer.classList.toggle('warn', left <= 30);
  }
  G.hudAcc = (G.hudAcc || 0) + dt;
  if (G.hudAcc > 0.25) {
    G.hudAcc = 0;
    renderHudPlayers();
    if (S.deployUi) S.deployUi.update(presence());
  }
  drawMinimap(t);
  G.renderer.render(G.scene, G.camera);
}

function sendMove(force) {
  if (!G?.me || S.phase !== 'playing') return;
  const p = G.me.mesh.position;
  const status = S.taskOpen ? (S.taskOpen === 6 ? 'At deploy console' : `Solving Mission ${S.taskOpen}`) : G.me.moving ? 'Moving' : 'Exploring';
  const msg = { x: +p.x.toFixed(2), z: +p.z.toFixed(2), ry: +G.me.mesh.rotation.y.toFixed(2), moving: G.me.moving, status };
  const key = JSON.stringify(msg);
  const now = performance.now();
  if (!force && key === G.lastSent && now - (G.lastSentAt || 0) < 1000) return;
  G.lastSent = key;
  G.lastSentAt = now;
  socket.emit('player:move', msg);
}

function lerpAngle(a, b, k) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

function updatePrompt() {
  const el = $('#hud-prompt');
  const btn = $('#btn-interact');
  if (!nearStation || S.taskOpen) { el.classList.add('hidden'); btn.classList.remove('ready'); return; }
  const m = nearStation.mission;
  const key = isTouch ? 'USE' : 'E';
  let html;
  el.classList.toggle('locked', nearStation.state !== 'active');
  if (nearStation.state === 'active') html = m.id === 6 ? `<kbd>${key}</kbd>Open the deploy console` : `<kbd>${key}</kbd>Start Mission ${m.id}: ${m.title}`;
  else if (nearStation.state === 'done') html = `✅ Mission ${m.id} solved${S.missions[m.id].by === S.name ? ' by you' : ' by ' + esc(S.missions[m.id].by)}`;
  else html = `🔒 Mission ${m.id} is locked`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.classList.remove('hidden');
  btn.classList.toggle('ready', nearStation.state === 'active');
}

// Live leaderboard: ranks players (solo) or teams (teams mode) by progress.
function renderHudPlayers() {
  const box = $('#hud-players');
  const rows = Object.values(S.squads).map((s) => {
    const pr = S.progress[s.id];
    const done = pr ? MISSIONS.filter((m) => pr.missions[m.id].done).length : 0;
    const lastAt = pr ? Math.max(0, ...MISSIONS.map((m) => pr.missions[m.id].at || 0)) : 0;
    const members = s.members.map((id) => S.players.get(id)).filter(Boolean);
    return { s, pr, done, lastAt, members };
  }).filter((r) => r.members.length);
  rows.forEach((r) => (r.points = r.pr?.points || 0));
  rows.sort((a, b) => (b.points - a.points) || (b.done - a.done) || (a.lastAt - b.lastAt));
  const html = '<div class="lb-head">🏆 LEADERBOARD</div>' + rows.map((r, i) => {
    const mine = r.s.id === S.mySquad;
    const finished = !!r.pr?.finishedAt;
    const medal = r.points > 0 ? (['🥇', '🥈', '🥉'][i] || `${i + 1}.`) : `${i + 1}.`;
    let name, sub, dot;
    if (S.mode === 'teams') {
      name = esc(r.s.label) + (mine ? ' (you)' : '');
      sub = r.members.map((p) => esc(p.name)).join(', ');
      dot = TEAM_COLORS[r.s.team - 1];
    } else {
      const p = r.members[0];
      const room = ROOMS.find((x) => x.id === (p.id === S.me && G?.me ? roomAt(G.me.mesh.position.x, G.me.mesh.position.z)?.id : p.room));
      name = esc(p.name) + (mine ? ' (you)' : '');
      sub = `${esc(p.status || '')}${room ? ' · ' + esc(room.name) : ''}`;
      dot = AVATAR_COLORS[p.avatar.color];
    }
    return `<div class="hud-player ${finished ? 'done' : ''} ${mine ? 'mine' : ''}"><span class="rank">${medal}</span><span class="dot" style="background:${dot}"></span><div><b>${name}</b><small>${sub}</small></div><span class="prog"><b>${r.points}</b><i>${finished ? '🏁' : r.done + '/6'}</i></span></div>`;
  }).join('');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// ------------------------------------------------------------------ minimap
const mm = $('#minimap');
const mctx = mm.getContext('2d');
function drawMinimap(t) {
  const W = mm.width = mm.clientWidth * 2, H = mm.height = mm.clientHeight * 2;
  const x0 = -32, x1 = 50, z0 = -24, z1 = 26;
  const s = Math.min(W / (x1 - x0), H / (z1 - z0));
  const ox = (W - (x1 - x0) * s) / 2, oz = (H - (z1 - z0) * s) / 2;
  const X = (x) => ox + (x - x0) * s, Z = (z) => oz + (z - z0) * s;
  mctx.clearRect(0, 0, W, H);
  for (const r of ROOMS) {
    mctx.fillStyle = r.floor;
    mctx.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
    if (!r.corridor) { mctx.strokeStyle = r.wall; mctx.lineWidth = 3; mctx.strokeRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s); }
  }
  if (G && !G.world.commandDoor.open) { mctx.fillStyle = '#ff3d6e'; mctx.fillRect(X(29.5), Z(0.3), 1 * s, 3.4 * s); }
  const next = MISSIONS.find((m) => !S.missions[m.id]?.done);
  if (next) {
    const r = 6 + Math.sin(t * 5) * 3;
    mctx.strokeStyle = '#ff5c8a'; mctx.lineWidth = 4;
    mctx.beginPath(); mctx.arc(X(next.station.x), Z(next.station.z), r + 6, 0, 7); mctx.stroke();
    mctx.fillStyle = '#ff5c8a';
    mctx.beginPath(); mctx.arc(X(next.station.x), Z(next.station.z), 5, 0, 7); mctx.fill();
  }
  for (const p of S.players.values()) {
    const pos = p.mesh.position;
    mctx.fillStyle = AVATAR_COLORS[p.avatar.color];
    mctx.strokeStyle = '#fff'; mctx.lineWidth = p.id === S.me ? 4 : 2;
    mctx.beginPath(); mctx.arc(X(pos.x), Z(pos.z), p.id === S.me ? 8 : 6, 0, 7); mctx.fill(); mctx.stroke();
  }
}

// ------------------------------------------------------------------ fx
function toast(html, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.innerHTML = html;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), 3600);
  setTimeout(() => t.remove(), 4000);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}
function confetti(n) {
  const box = $('#confetti');
  const colors = ['#ff5c8a', '#3d8bff', '#2fcf7a', '#ffcf3f', '#a35cff', '#ff8a5c'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'confetto';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 1.6 + Math.random() * 1.8 + 's';
    c.style.animationDelay = Math.random() * 0.4 + 's';
    box.append(c);
    setTimeout(() => c.remove(), 4000);
  }
}

// Test hooks (only with ?debug=1): lets automated tests teleport and read state.
if (params.get('debug') === '1') {
  window.fdeDebug = {
    S, get G() { return G; },
    teleport(x, z) { if (G?.me) { G.me.mesh.position.set(x, 0, z); sendMove(true); } },
    interact: () => tryInteract(),
    submit: (mission, answer) => new Promise((r) => socket.emit('task:submit', { mission, answer }, r)),
    deploy: () => new Promise((r) => socket.emit('deploy', {}, r)),
    timeLeft: () => Math.round((S.endTime - (Date.now() + S.clockOffset)) / 1000),
    totalSeconds: GAME_SECONDS,
  };
}

// Show a clear message when the page was opened without the game server behind it.
socket.on('connect_error', () => {
  const hint = document.querySelector('.welcome-card .hint');
  if (hint) hint.innerHTML = '<b style="color:#e0294f">⚠️ Cannot reach the game server.</b> Open the game through its server link (npm start or your Render link).';
});
socket.on('connect', () => {
  const hint = document.querySelector('.welcome-card .hint');
  if (hint) hint.textContent = '3–6 players · each player uses their own phone or laptop';
});

// ------------------------------------------------------------------ start
show('welcome');
const roomParam = (params.get('room') || '').toUpperCase();
if (roomParam) openSetup('join', roomParam);
