// Builds the 3D MNC office: floors, walls with doorways, furniture, signs and mission stations.
import * as THREE from 'three';
import { ROOMS, MISSIONS, COMMAND_DOOR } from './map-data.js';
import { roundRect } from './character.js';

const WALL_H = 2.4;
const WALL_T = 0.5;

export function buildWorld(scene, { lowQuality = false } = {}) {
  const colliders = [];
  const animated = []; // objects with an update(t) function
  const stations = {};

  const toon = (c, extra) => new THREE.MeshToonMaterial({ color: c, ...extra });
  const matCache = new Map();
  const mat = (c) => { if (!matCache.has(c)) matCache.set(c, toon(c)); return matCache.get(c); };

  function box(w, h, d, color, x, y, z, { collide = true, pad = 0.05, rotY = 0, material = null, shadow = true } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material || mat(color));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = shadow && !lowQuality;
    m.receiveShadow = true;
    scene.add(m);
    if (collide) {
      const rw = Math.abs(rotY % Math.PI) > 0.5 ? d : w;
      const rd = Math.abs(rotY % Math.PI) > 0.5 ? w : d;
      colliders.push({ x0: x - rw / 2 - pad, x1: x + rw / 2 + pad, z0: z - rd / 2 - pad, z1: z + rd / 2 + pad, on: true });
    }
    return m;
  }
  function cyl(r, h, color, x, y, z, collide = true, seg = 16) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat(color));
    m.position.set(x, y, z);
    m.castShadow = !lowQuality;
    scene.add(m);
    if (collide) colliders.push({ x0: x - r, x1: x + r, z0: z - r, z1: z + r, on: true });
    return m;
  }

  // ---------- ground + floors
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toon('#8fd694'));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  for (const r of ROOMS) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), toon(r.floor));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
    floor.receiveShadow = true;
    scene.add(floor);
    // tile grid
    const grid = new THREE.GridHelper(Math.max(w, d), Math.max(w, d) / 2, 0xffffff, 0xffffff);
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    grid.position.copy(floor.position).setY(0.01);
    grid.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    scene.add(grid);
  }

  // ---------- walls (deduplicated, with door gaps)
  const seen = new Set();
  function wallSegment(orient, fixed, a0, a1, color) {
    const key = `${orient}:${fixed}:${Math.min(a0, a1)}:${Math.max(a0, a1)}`;
    if (seen.has(key) || a1 - a0 < 0.05) return;
    seen.add(key);
    const len = a1 - a0, mid = (a0 + a1) / 2;
    if (orient === 'h') box(len + WALL_T, WALL_H, WALL_T, color, mid, WALL_H / 2, fixed, { pad: 0 });
    else box(WALL_T, WALL_H, len + WALL_T, color, fixed, WALL_H / 2, mid, { pad: 0 });
    // white cap on top for a clean cartoon outline
    const cap = orient === 'h'
      ? new THREE.Mesh(new THREE.BoxGeometry(len + WALL_T + 0.04, 0.12, WALL_T + 0.08), mat('#ffffff'))
      : new THREE.Mesh(new THREE.BoxGeometry(WALL_T + 0.08, 0.12, len + WALL_T + 0.04), mat('#ffffff'));
    cap.position.set(orient === 'h' ? mid : fixed, WALL_H + 0.06, orient === 'h' ? fixed : mid);
    scene.add(cap);
  }
  function wallWithDoor(orient, fixed, a0, a1, door, color) {
    if (!door) return wallSegment(orient, fixed, a0, a1, color);
    const g0 = door.at - door.w / 2, g1 = door.at + door.w / 2;
    wallSegment(orient, fixed, a0, g0, color);
    wallSegment(orient, fixed, g1, a1, color);
    // door frame posts + header
    for (const p of [g0, g1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.62, WALL_H + 0.1, 0.62), mat('#ffffff'));
      post.position.set(orient === 'h' ? p : fixed, (WALL_H + 0.1) / 2, orient === 'h' ? fixed : p);
      scene.add(post);
    }
  }
  for (const r of ROOMS) {
    if (r.corridor) continue;
    const d = r.door;
    const rng = r.wallRange || {};
    wallWithDoor('h', r.z0, ...(rng.n || [r.x0, r.x1]), d?.side === 'n' ? d : null, r.wall);
    wallWithDoor('h', r.z1, ...(rng.s || [r.x0, r.x1]), d?.side === 's' ? d : null, r.wall);
    wallWithDoor('v', r.x0, ...(rng.w || [r.z0, r.z1]), d?.side === 'w' ? d : null, r.wall);
    wallWithDoor('v', r.x1, ...(rng.e || [r.z0, r.z1]), d?.side === 'e' ? d : null, r.wall);
  }
  const corr = ROOMS.find((r) => r.corridor);
  wallSegment('v', corr.x0, corr.z0, corr.z1, corr.wall);

  // ---------- door signs (on the corridor side)
  for (const r of ROOMS) {
    if (r.corridor || !r.door) continue;
    const sign = signMesh(r.name, r.wall, 4.2);
    const d = r.door;
    if (d.side === 's') { sign.position.set(d.at, WALL_H + 0.75, r.z1 + 0.3); }
    if (d.side === 'n') { sign.position.set(d.at, WALL_H + 0.75, r.z0 - 0.3); sign.rotation.y = Math.PI; }
    if (d.side === 'w') { sign.position.set(r.x0 - 0.3, WALL_H + 0.75, d.at); sign.rotation.y = -Math.PI / 2; }
    scene.add(sign);
    // the same sign visible from inside the room, so players always know where they are
    const inner = signMesh(r.name, r.wall, 4.2);
    inner.position.copy(sign.position);
    inner.rotation.y = sign.rotation.y + Math.PI;
    if (d.side === 's') inner.position.z -= 0.6;
    if (d.side === 'n') inner.position.z += 0.6;
    if (d.side === 'w') inner.position.x += 0.6;
    scene.add(inner);
  }

  // ---------- room furniture
  furnishLobby();
  furnishMeeting();
  furnishData();
  furnishAI();
  furnishAPI();
  furnishServer();
  furnishCommand();
  furnishCorridor();

  // ---------- mission stations
  for (const m of MISSIONS) stations[m.id] = buildStation(m);

  // ---------- Command Centre locked door (force field)
  const fieldMat = new THREE.MeshBasicMaterial({ color: '#ff3d6e', transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  const field = new THREE.Mesh(new THREE.BoxGeometry(0.2, WALL_H, COMMAND_DOOR.w), fieldMat);
  field.position.set(COMMAND_DOOR.x, WALL_H / 2, COMMAND_DOOR.z);
  scene.add(field);
  const lockSign = signMesh('🔒 LOCKED – restore the server first', '#ff3d6e', 5.2);
  lockSign.position.set(COMMAND_DOOR.x - 0.4, 1.3, COMMAND_DOOR.z);
  lockSign.rotation.y = -Math.PI / 2;
  scene.add(lockSign);
  const fieldCollider = { x0: COMMAND_DOOR.x - 0.4, x1: COMMAND_DOOR.x + 0.4, z0: COMMAND_DOOR.z - COMMAND_DOOR.w / 2, z1: COMMAND_DOOR.z + COMMAND_DOOR.w / 2, on: true };
  colliders.push(fieldCollider);
  const commandDoor = {
    open: false,
    setOpen(open) {
      if (open === this.open) return;
      this.open = open;
      fieldCollider.on = !open;
      lockSign.visible = !open;
      field.visible = !open;
    },
  };
  animated.push((t) => { fieldMat.opacity = 0.3 + Math.sin(t * 4) * 0.12; });

  return { colliders, stations, animated, commandDoor };

  // ================================================================= helpers
  function signMesh(text, color, width) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 0, 0, 512, 112, 26); ctx.fill();
    ctx.fillStyle = color;
    roundRect(ctx, 8, 8, 496, 96, 20); ctx.fill();
    ctx.fillStyle = '#ffffff';
    let size = 54;
    ctx.font = `800 ${size}px "Baloo 2", "Trebuchet MS", sans-serif`;
    while (ctx.measureText(text).width > 470 && size > 20) { size -= 2; ctx.font = `800 ${size}px "Baloo 2", "Trebuchet MS", sans-serif`; }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 60);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.Mesh(new THREE.PlaneGeometry(width, width * 112 / 512), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  }

  function screenTexture(kind, accent) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#14183a'; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = accent; ctx.fillRect(0, 0, 256, 18);
    if (kind === 'bars') {
      for (let i = 0; i < 7; i++) { const h = 20 + Math.random() * 110; ctx.fillStyle = i % 2 ? accent : '#ffffff'; ctx.fillRect(18 + i * 33, 150 - h, 22, h); }
    } else if (kind === 'line') {
      ctx.strokeStyle = accent; ctx.lineWidth = 5; ctx.beginPath();
      for (let i = 0; i <= 10; i++) ctx.lineTo(10 + i * 23.6, 130 - Math.random() * 90 - i * 3);
      ctx.stroke();
    } else if (kind === 'code') {
      for (let i = 0; i < 9; i++) { ctx.fillStyle = ['#6effa8', '#7db7ff', '#ffcf3f', '#ff8ab0'][i % 4]; ctx.fillRect(14 + (i % 3) * 14, 30 + i * 14, 60 + Math.random() * 150, 7); }
    } else if (kind === 'pie') {
      let a = 0; const cols = [accent, '#ffffff', '#ffcf3f', '#6effa8'];
      for (let i = 0; i < 4; i++) { const s = 0.4 + Math.random() * 1.6; ctx.fillStyle = cols[i]; ctx.beginPath(); ctx.moveTo(128, 90); ctx.arc(128, 90, 60, a, a + s); ctx.fill(); a += s; }
    } else if (kind === 'map') {
      ctx.fillStyle = '#2e3570';
      for (let i = 0; i < 30; i++) ctx.fillRect(Math.random() * 240, 24 + Math.random() * 126, 14, 8);
      for (let i = 0; i < 8; i++) { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(Math.random() * 240 + 8, 30 + Math.random() * 120, 5, 0, 7); ctx.fill(); }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function monitor(x, y, z, rotY = 0, kind = 'bars', accent = '#3d8bff', w = 1.0, h = 0.62) {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.06), mat('#1b1f3b'));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: screenTexture(kind, accent) }));
    scr.position.z = 0.035;
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), mat('#1b1f3b'));
    stand.position.y = -h / 2 - 0.12;
    g.add(frame, scr, stand);
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    scene.add(g);
    return g;
  }

  function desk(x, z, rotY = 0, accent = '#3d8bff', kind = 'bars', chair = true) {
    // rotY 0 = person sits on +z side facing -z
    const top = box(2.0, 0.12, 1.0, '#ffffff', x, 0.82, z, { rotY, pad: 0.15 });
    const legsCol = '#b8c0cc';
    const dx = Math.cos(rotY), dz = -Math.sin(rotY);
    for (const s of [-0.9, 0.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.8, 0.9), mat(legsCol));
      leg.position.set(x + dx * s, 0.4, z + dz * s);
      leg.rotation.y = rotY;
      scene.add(leg);
    }
    const back = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY)).multiplyScalar(-0.25);
    monitor(x + back.x, 1.28, z + back.z, rotY, kind, accent);
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.2), mat('#dfe3f5'));
    kb.position.set(x - back.x * 0.6, 0.9, z - back.z * 0.6); kb.rotation.y = rotY; scene.add(kb);
    if (chair) {
      const cpos = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY)).multiplyScalar(0.95);
      const seat = cyl(0.32, 0.12, accent, x + cpos.x, 0.5, z + cpos.z, false);
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.1), mat(accent));
      backrest.position.set(x + cpos.x * 1.33, 0.82, z + cpos.z * 1.33); backrest.rotation.y = rotY; scene.add(backrest);
      const pole = cyl(0.05, 0.45, '#1b1f3b', x + cpos.x, 0.22, z + cpos.z, false);
      colliders.push({ x0: x + cpos.x - 0.35, x1: x + cpos.x + 0.35, z0: z + cpos.z - 0.35, z1: z + cpos.z + 0.35, on: true });
      void seat; void pole;
    }
    return top;
  }

  function plant(x, z, s = 1) {
    cyl(0.32 * s, 0.5 * s, '#c96b3c', x, 0.25 * s, z, true);
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 * s, 0), mat('#2fbf6a'));
    leaves.position.set(x, 0.95 * s, z);
    leaves.castShadow = !lowQuality;
    scene.add(leaves);
    const l2 = leaves.clone(); l2.scale.setScalar(0.7); l2.position.y += 0.5 * s; l2.position.x += 0.1; scene.add(l2);
  }

  function floatingText(text, color, x, y, z, w = 3) {
    const s = signMesh(text, color, w);
    s.position.set(x, y, z);
    scene.add(s);
    return s;
  }

  function furnishLobby() {
    // reception counter (curved look from boxes)
    box(6, 1.1, 1.2, '#ffffff', 0, 0.55, 19.5);
    box(6.2, 0.15, 1.4, '#ffcf3f', 0, 1.18, 19.5, { collide: false });
    monitor(-1.5, 1.6, 19.6, Math.PI, 'pie', '#ff5c8a', 0.7, 0.45);
    monitor(1.5, 1.6, 19.6, Math.PI, 'line', '#3d8bff', 0.7, 0.45);
    // company logo wall
    const logo = floatingText('NOVA GLOBAL CORP', '#1b1f3b', 0, 1.9, 23.6, 6);
    logo.rotation.y = Math.PI;
    const welcome = floatingText('Welcome, new FDEs! 👋', '#ff5c8a', 0, 1.0, 23.6, 4);
    welcome.rotation.y = Math.PI;
    // sofas
    for (const sx of [-7, 7]) {
      box(1.2, 0.5, 3.2, '#5aa9ff', sx, 0.25, 16);
      box(0.35, 0.9, 3.2, '#3d8bff', sx + (sx < 0 ? -0.5 : 0.5), 0.45, 16, { collide: false });
    }
    box(1.3, 0.4, 1.3, '#ffffff', -5, 0.2, 16);
    plant(-8.8, 22.8); plant(8.8, 22.8); plant(-8.8, 9.3, 0.8); plant(8.8, 9.3, 0.8);
  }

  function furnishMeeting() {
    // long table with chairs
    box(8, 0.15, 2.6, '#ffffff', -20, 0.85, -11);
    for (const sx of [-3.4, 3.4]) box(0.3, 0.8, 2.0, '#d9dde8', -20 + sx, 0.4, -11, { collide: false });
    for (let i = 0; i < 4; i++) {
      for (const sz of [-1.9, 1.9]) {
        cyl(0.32, 0.5, '#ffb26b', -23 + i * 2, 0.25, -11 + sz, true);
      }
    }
    // presentation screen
    const scr = monitor(-20, 1.6, -21.6, 0, 'bars', '#ff8a5c', 5, 2.4);
    void scr;
    floatingText('CLIENT: MEGAMART RETAIL', '#ff8a5c', -20, 3.2, -21.6, 4.5);
    plant(-29, -5, 0.8); plant(-11, -21);
  }

  function furnishData() {
    for (const [x, z] of [[-6, -9], [6, -9], [-6, -13], [6, -13]]) desk(x, z, 0, '#3d8bff', ['bars', 'line', 'pie', 'code'][Math.abs(x + z) % 4]);
    // filing cabinets / database cylinders
    for (let i = 0; i < 4; i++) {
      const c = cyl(0.55, 1.4, '#5aa9ff', -8.6 + i * 1.3, 0.7, -21, true, 20);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 20), mat('#ffffff'));
      ring.rotation.x = Math.PI / 2; ring.position.set(c.position.x, 1.0, -21); scene.add(ring);
    }
    plant(9, -5, 0.8);
  }

  function furnishAI() {
    for (const [x, z] of [[14, -9], [26, -9], [14, -13], [26, -13]]) desk(x, z, 0, '#9b7bff', 'code');
    // floating brain hologram
    const holo = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), new THREE.MeshBasicMaterial({ color: '#b69cff', wireframe: true }));
    holo.position.set(20, 2.6, -10.5);
    scene.add(holo);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color: '#e5dbff' }));
    core.position.copy(holo.position);
    scene.add(core);
    cyl(0.9, 0.3, '#9b7bff', 20, 0.15, -10.5, true, 24);
    animated.push((t) => { holo.rotation.y = t * 0.8; holo.rotation.x = t * 0.3; holo.position.y = 2.6 + Math.sin(t * 2) * 0.15; core.position.y = holo.position.y; });
    floatingText('AI MODEL v2.1', '#9b7bff', 20, 4.2, -10.5, 2.6);
    plant(29, -5, 0.8);
  }

  function furnishAPI() {
    for (const [x, z] of [[-26, 12], [-14, 12]]) desk(x, z, Math.PI, '#3cc98a', 'code');
    // connector nodes on the floor joined by cables
    const nodes = [[-27, 16.5, '🗄️'], [-23, 16.5, '🔌'], [-17, 16.5, '🧠'], [-13, 16.5, '📊']];
    nodes.forEach(([x, z], i) => {
      const n = cyl(0.5, 0.9, '#3cc98a', x, 0.45, z, true, 6);
      void n;
      if (i < nodes.length - 1) {
        const nx = nodes[i + 1][0];
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, nx - x - 1, 8), mat('#1b1f3b'));
        cable.rotation.z = Math.PI / 2; cable.position.set((x + nx) / 2, 0.15, z); scene.add(cable);
      }
    });
    monitor(-20, 1.7, 23.6, Math.PI, 'map', '#3cc98a', 4, 1.8);
    plant(-29, 23, 0.8); plant(-11, 9.3, 0.8);
  }

  function furnishServer() {
    const leds = [];
    for (let row = 0; row < 2; row++) {
      for (const x of [12.5, 14.5, 16.5, 23.5, 25.5, 27.5]) {
        const z = 12 + row * 4;
        box(1.3, 2.1, 1.0, '#1b1f3b', x, 1.05, z);
        for (let k = 0; k < 6; k++) {
          const led = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: '#2bb5c4' }));
          led.position.set(x, 0.35 + k * 0.3, z + 0.52 * (row === 0 ? 1 : -1));
          scene.add(led);
          leds.push(led);
        }
      }
    }
    const colors = ['#2bb5c4', '#6effa8', '#ffcf3f', '#ff6b8b'];
    let acc = 0;
    animated.push((t, dt) => {
      acc += dt;
      if (acc < 0.25) return;
      acc = 0;
      for (const l of leds) if (Math.random() < 0.3) l.material = new THREE.MeshBasicMaterial({ color: colors[Math.floor(Math.random() * colors.length)] });
    });
    // AC unit
    box(3, 1.6, 0.8, '#d6eef0', 28.5, 0.8, 22);
    plant(11, 23, 0.7);
  }

  function furnishCommand() {
    // big video wall
    monitor(47.6, 2.0, -0.5, -Math.PI / 2, 'map', '#ff5c8a', 6, 2.6);
    monitor(47.6, 2.0, 8.5, -Math.PI / 2, 'line', '#ffcf3f', 4, 2.0);
    floatingText('COMMAND CENTRE', '#ff5c8a', 47.5, 3.9, 4, 6).rotation.y = -Math.PI / 2;
    // semicircle of desks
    desk(38, -3, Math.PI, '#ff5c8a', 'bars');
    desk(38, 15, 0, '#ff5c8a', 'pie');
    plant(31.5, -5, 0.8); plant(31.5, 17, 0.8); plant(47, 17, 0.8);
  }

  function furnishCorridor() {
    for (const x of [-25, -15, -5, 5, 15, 25]) {
      plant(x, -3.2, 0.7);
    }
    // water cooler
    box(0.6, 1.3, 0.6, '#ffffff', -29.2, 0.65, 7);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 12), new THREE.MeshToonMaterial({ color: '#7db7ff', transparent: true, opacity: 0.8 }));
    bottle.position.set(-29.2, 1.55, 7); scene.add(bottle);
    // arrow on floor to Command Centre
    const arrow = floatingText('➜ COMMAND CENTRE', '#ff5c8a', 26, 0.03, 2, 3.4);
    arrow.rotation.x = -Math.PI / 2;
  }

  function buildStation(m) {
    const g = new THREE.Group();
    g.position.set(m.station.x, 0, m.station.z);
    scene.add(g);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.0, 20), mat('#ffffff'));
    pedestal.position.y = 0.5;
    pedestal.castShadow = !lowQuality;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.1), mat('#1b1f3b'));
    top.position.set(0, 1.35, 0);
    top.rotation.x = -0.5;
    const screenMat = new THREE.MeshBasicMaterial({ color: '#3d8bff' });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.55), screenMat);
    screen.position.set(0, 1.37, 0.06);
    screen.rotation.x = -0.5;
    const ringMat = new THREE.MeshBasicMaterial({ color: '#3d8bff', transparent: true, opacity: 0.8 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.8, 40), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(pedestal, top, screen, ring);
    colliders.push({ x0: m.station.x - 0.7, x1: m.station.x + 0.7, z0: m.station.z - 0.7, z1: m.station.z + 0.7, on: true });

    if (m.id === 6) { // big deploy button
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.2, 24), toon('#ff3d6e'));
      btn.position.set(0, 1.1, 0.0);
      g.add(btn);
    }

    // floating marker (canvas sprite)
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    marker.scale.set(1.2, 1.2, 1);
    marker.position.y = 2.8;
    marker.renderOrder = 9;
    g.add(marker);

    const station = {
      mission: m, group: g, state: null,
      setState(state) { // 'locked' | 'active' | 'done'
        if (state === this.state) return;
        this.state = state;
        const color = state === 'done' ? '#2fcf7a' : state === 'active' ? '#ff5c8a' : '#9aa0bd';
        ringMat.color.set(color);
        screenMat.color.set(state === 'done' ? '#2fcf7a' : state === 'active' ? '#3d8bff' : '#3a3f63');
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 128, 128);
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(64, 64, 58, 0, 7); ctx.fill();
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(64, 64, 50, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '800 60px "Baloo 2", sans-serif';
        ctx.fillText(state === 'done' ? '✓' : state === 'active' ? (m.id === 6 ? '🚀' : '!') : '🔒', 64, 68);
        tex.needsUpdate = true;
      },
    };
    animated.push((t) => {
      const active = station.state === 'active';
      marker.position.y = 2.8 + (active ? Math.sin(t * 4 + m.id) * 0.2 : 0);
      const s = active ? 1 + Math.sin(t * 5) * 0.06 : 1;
      ring.scale.set(s, s, s);
      ringMat.opacity = active ? 0.6 + Math.sin(t * 5) * 0.3 : 0.6;
    });
    station.setState('locked');
    return station;
  }
}

// Push a circle (player) out of all active colliders. Returns the corrected position.
export function resolveCollisions(pos, radius, colliders) {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const c of colliders) {
      if (!c.on) continue;
      const cx = Math.max(c.x0, Math.min(pos.x, c.x1));
      const cz = Math.max(c.z0, Math.min(pos.z, c.z1));
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * radius;
        pos.z = cz + (dz / d) * radius;
      } else {
        // centre is inside the box: push out along the shortest axis
        const pushes = [[c.x0 - radius - pos.x, 0], [c.x1 + radius - pos.x, 0], [0, c.z0 - radius - pos.z], [0, c.z1 + radius - pos.z]];
        pushes.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        pos.x += pushes[0][0]; pos.z += pushes[0][1];
      }
      moved = true;
    }
    if (!moved) break;
  }
  return pos;
}
