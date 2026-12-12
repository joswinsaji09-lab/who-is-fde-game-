// Original cartoon "engineer" characters: round body, big head, stubby limbs and one accessory.
import * as THREE from 'three';
import { AVATAR_COLORS } from './map-data.js';

const SKIN = ['#f2c7a5', '#d9a27a', '#a86f4c', '#ffdbbd', '#c58b63', '#8d5a3b'];

function toon(color, extra = {}) {
  return new THREE.MeshToonMaterial({ color, ...extra });
}

export function buildCharacter(avatar = { color: 0, acc: 0 }) {
  const color = new THREE.Color(AVATAR_COLORS[avatar.color] || AVATAR_COLORS[0]);
  const dark = color.clone().multiplyScalar(0.7);
  const skin = SKIN[(avatar.color + avatar.acc) % SKIN.length];
  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs while walking
  root.add(body);

  // legs
  const legMat = toon('#2b3058');
  const legs = [];
  for (const sx of [-0.18, 0.18]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 0.55, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.32, 4, 10), legMat);
    leg.position.y = -0.27;
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), toon('#ffffff'));
    shoe.scale.set(1, 0.6, 1.4);
    shoe.position.set(0, -0.5, 0.05);
    pivot.add(leg, shoe);
    body.add(pivot);
    legs.push(pivot);
  }

  // torso (hoodie)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.45, 6, 16), toon(color));
  torso.position.y = 1.05;
  torso.scale.set(1, 1, 0.85);
  body.add(torso);
  // ID badge + lanyard
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.03), toon('#ffffff'));
  badge.position.set(0.14, 1.0, 0.37);
  badge.rotation.x = -0.15;
  const badgeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.035), toon(dark));
  badgeStripe.position.copy(badge.position).add(new THREE.Vector3(0, 0.08, 0.002));
  badgeStripe.rotation.x = -0.15;
  body.add(badge, badgeStripe);

  // arms
  const arms = [];
  for (const sx of [-0.5, 0.5]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 1.3, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 4, 10), toon(dark));
    arm.position.y = -0.28;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), toon(skin));
    hand.position.y = -0.55;
    pivot.add(arm, hand);
    pivot.rotation.z = sx < 0 ? -0.12 : 0.12;
    body.add(pivot);
    arms.push(pivot);
  }

  // head
  const head = new THREE.Group();
  head.position.y = 1.95;
  body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 18), toon(skin));
  head.add(skull);
  const eyeMat = toon('#1b1f3b');
  for (const sx of [-0.16, 0.16]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), eyeMat);
    eye.scale.set(1, 1.35, 0.6);
    eye.position.set(sx, 0.04, 0.42);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), toon('#ffffff'));
    shine.position.set(sx + 0.025, 0.09, 0.46);
    head.add(eye, shine);
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 14, Math.PI), eyeMat);
  smile.position.set(0, -0.13, 0.42);
  smile.rotation.z = Math.PI;
  head.add(smile);
  for (const sx of [-0.27, 0.27]) {
    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), new THREE.MeshBasicMaterial({ color: '#ff8fa3', transparent: true, opacity: 0.6 }));
    blush.position.set(sx, -0.08, 0.385);
    blush.rotation.y = sx * 1.1;
    head.add(blush);
  }

  // hair cap (hidden by some hats)
  const hairColor = ['#3a2a20', '#1b1b1f', '#6b3f22', '#c98b3d', '#2b1d3b', '#5b2a1a'][avatar.color % 6];
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.48, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), toon(hairColor));
  hair.rotation.x = -0.25;
  head.add(hair);

  addAccessory(head, avatar.acc, color, hair);

  root.userData = { body, legs, arms, head, phase: Math.random() * 6, jumpV: 0, jumpY: 0 };
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return root;
}

function addAccessory(head, acc, color, hair) {
  const ink = toon('#1b1f3b');
  if (acc === 0) { // headset
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 24, Math.PI), ink);
    band.position.y = 0.02;
    head.add(band);
    for (const sx of [-0.5, 0.5]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 16), toon(color));
      cup.rotation.z = Math.PI / 2;
      cup.position.set(sx, 0, 0);
      head.add(cup);
    }
    const mic = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.32, 4, 6), ink);
    mic.position.set(0.4, -0.18, 0.22);
    mic.rotation.set(0.2, 0, 1.1);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), toon(color));
    tip.position.set(0.22, -0.27, 0.34);
    head.add(mic, tip);
  } else if (acc === 1) { // cap
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.49, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), toon(color));
    cap.rotation.x = -0.1;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20, 1, false, -Math.PI / 2, Math.PI), toon(color));
    brim.position.set(0, 0.12, 0.3);
    brim.scale.set(1, 1, 1.3);
    head.add(cap, brim);
  } else if (acc === 2) { // glasses
    for (const sx of [-0.16, 0.16]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 20), ink);
      ring.position.set(sx, 0.05, 0.44);
      head.add(ring);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.02), ink);
    bridge.position.set(0, 0.07, 0.46);
    head.add(bridge);
  } else if (acc === 3) { // hard hat
    hair.visible = false;
    const hat = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), toon('#ffcf3f'));
    hat.position.y = 0.08;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 24), toon('#ffcf3f'));
    rim.position.y = 0.1;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.9), toon('#f0b400'));
    ridge.position.y = 0.52;
    head.add(hat, rim, ridge);
  } else if (acc === 4) { // bun
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), hair.material);
    bun.position.set(0, 0.5, -0.15);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 16), toon(color));
    tie.position.set(0, 0.38, -0.12);
    tie.rotation.x = Math.PI / 2 - 0.4;
    head.add(bun, tie);
  } else { // beanie
    hair.visible = false;
    const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), toon(color));
    beanie.position.y = 0.05;
    const fold = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.07, 8, 24), toon('#ffffff'));
    fold.rotation.x = Math.PI / 2;
    fold.position.y = 0.08;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), toon('#ffffff'));
    pom.position.y = 0.58;
    head.add(beanie, fold, pom);
  }
}

// Walking/idle animation. speed01: 0 idle .. 1 full speed.
export function animateCharacter(ch, dt, speed01) {
  const u = ch.userData;
  u.phase += dt * (speed01 > 0.05 ? 10 : 2.2);
  const s = Math.sin(u.phase);
  const amp = 0.75 * speed01;
  u.legs[0].rotation.x = s * amp;
  u.legs[1].rotation.x = -s * amp;
  u.arms[0].rotation.x = -s * amp * 0.9;
  u.arms[1].rotation.x = s * amp * 0.9;
  const bob = speed01 > 0.05 ? Math.abs(Math.cos(u.phase)) * 0.08 : Math.sin(u.phase) * 0.02;
  u.body.position.y = bob + u.jumpY;
  u.head.rotation.z = speed01 > 0.05 ? s * 0.05 : Math.sin(u.phase * 0.5) * 0.04;
  // jump physics
  if (u.jumpY > 0 || u.jumpV > 0) {
    u.jumpV -= 22 * dt;
    u.jumpY = Math.max(0, u.jumpY + u.jumpV * dt);
    if (u.jumpY === 0) u.jumpV = 0;
  }
}

export function jump(ch) {
  if (ch.userData.jumpY === 0) ch.userData.jumpV = 7;
}

export function makeTextSprite(text, { bg = 'rgba(27,31,59,0.85)', fg = '#ffffff', size = 44, scale = 0.012 } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `800 ${size}px "Baloo 2", "Trebuchet MS", sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = w;
  c.height = size * 1.5;
  ctx.font = `800 ${size}px "Baloo 2", "Trebuchet MS", sans-serif`;
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, c.width, c.height, c.height / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(c.width * scale, c.height * scale, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
