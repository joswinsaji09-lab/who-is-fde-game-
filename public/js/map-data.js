// Shared map + mission definitions (used by both the server and the browser).
// Coordinates are in metres on the X/Z ground plane.

export const ROOMS = [
  { id: 'meeting', name: 'Client Meeting Room', x0: -30, x1: -10, z0: -22, z1: -4, floor: '#f7dcb4', wall: '#ffb26b', door: { side: 's', at: -20, w: 3.4 } },
  { id: 'data', name: 'Data Department', x0: -10, x1: 10, z0: -22, z1: -4, floor: '#cde7ff', wall: '#5aa9ff', door: { side: 's', at: 0, w: 3.4 } },
  { id: 'ai', name: 'AI Development Lab', x0: 10, x1: 30, z0: -22, z1: -4, floor: '#e6d9ff', wall: '#9b7bff', door: { side: 's', at: 20, w: 3.4 } },
  { id: 'api', name: 'API Integration Dept', x0: -30, x1: -10, z0: 8, z1: 24, floor: '#d3f5e2', wall: '#3cc98a', door: { side: 'n', at: -20, w: 3.4 } },
  { id: 'lobby', name: 'Reception / Lobby', x0: -10, x1: 10, z0: 8, z1: 24, floor: '#fff3c4', wall: '#ffcf3f', door: { side: 'n', at: 0, w: 6 } },
  { id: 'server', name: 'Server Room', x0: 10, x1: 30, z0: 8, z1: 24, floor: '#d6eef0', wall: '#2bb5c4', door: { side: 'n', at: 20, w: 3.4 } },
  // Command Centre: its west wall only spans the corridor (the neighbouring rooms' walls close the corners).
  { id: 'command', name: 'Command Centre', x0: 30, x1: 48, z0: -6, z1: 18, floor: '#ffd9e6', wall: '#ff5c8a', door: { side: 'w', at: 2, w: 3.4 }, wallRange: { w: [-4, 8] } },
  { id: 'corridor', name: 'Main Corridor', x0: -30, x1: 30, z0: -4, z1: 8, floor: '#eef0f4', wall: '#b8c0cc', corridor: true },
];

export const MISSIONS = [
  { id: 1, room: 'meeting', title: 'Understand the Client', short: 'Client needs', station: { x: -20, z: -15 } },
  { id: 2, room: 'data', title: 'Investigate the Data', short: 'Data fixed', station: { x: 0, z: -17 } },
  { id: 3, room: 'ai', title: 'Fix the AI System', short: 'AI fixed', station: { x: 20, z: -17 } },
  { id: 4, room: 'api', title: 'Connect the Systems', short: 'Systems connected', station: { x: -20, z: 19 } },
  { id: 5, room: 'server', title: 'Restore the Server', short: 'Server online', station: { x: 20, z: 20 } },
  { id: 6, room: 'command', title: 'Deploy the Solution', short: 'Deployed', station: { x: 42, z: 6 } },
];

export const COMMAND_DOOR = { x: 30, z: 2, w: 3.4 };
export const GAME_SECONDS = 300; // 5 minutes
export const MAX_PLAYERS = 6;
export const WRONG_LOCK_SECONDS = 5; // a wrong answer locks that mission for 5 seconds
export const TEAM_COUNT = 3;
// Point system
export const POINTS = {
  mission: 100, // each mission solved
  firstBonus: 50, // first player/team to solve that mission
  wrong: -20, // each wrong answer (score never drops below 0)
  deploy: 200, // deploying the solution
  perSecondLeft: 1, // + 1 point for every second left on the clock when you deploy
};
export const TEAM_COLORS = ['#3d8bff', '#ff4f6d', '#2fcf7a'];

export function roomAt(x, z) {
  for (const r of ROOMS) {
    if (r.corridor) continue;
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  }
  const c = ROOMS.find((r) => r.corridor);
  if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) return c;
  return null;
}

export function inCommandCentre(x, z) {
  const r = ROOMS.find((r) => r.id === 'command');
  return x > r.x0 + 0.3 && x < r.x1 && z > r.z0 && z < r.z1;
}

export const AVATAR_COLORS = ['#ff4f6d', '#3d8bff', '#2fcf7a', '#ffb020', '#a35cff', '#ff7ad9'];
export const AVATAR_ACCESSORIES = ['Headset', 'Cap', 'Glasses', 'Hard hat', 'Bun', 'Beanie'];
