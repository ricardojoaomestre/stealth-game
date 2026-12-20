import { patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1180, h: 650 };
const lobbyGate = [245, 357], serviceGate = [558, 670], archiveGate = [382, 492];

export default {
  id: 'security-archives',
  codeName: '04 // SECURITY ARCHIVES',
  briefing: 'Pick up the Yellow Keycard from the west side desk, open the Archives, and download Personnel Files.',
  parTime: 105,
  bounds,
  playerSpawn: { x: 155, y: 305, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(420, 100, 750, [lobbyGate, serviceGate]),
    ...verticalWall(850, 100, 750, [archiveGate]),
    { x: 205, y: 452, w: 112, h: 29 },
    { x: 100, y: 506, w: 207, h: 26 },
    { x: 552, y: 178, w: 38, h: 154 },
    { x: 650, y: 481, w: 133, h: 32 },
    { x: 529, y: 577, w: 39, h: 124 },
    { x: 963, y: 210, w: 37, h: 160 },
    { x: 964, y: 514, w: 153, h: 32 },
    { x: 1114, y: 357, w: 36, h: 112 },
  ],
  doors: [
    verticalDoor('lobby', 420, lobbyGate),
    verticalDoor('service', 420, serviceGate),
    verticalDoor('archives', 850, archiveGate, { locked: true, keyColor: 'YELLOW' }),
  ],
  lights: [
    { id: 'key-desk-lamp', x: 311, y: 405, radius: 126, isOn: true, shootable: true, switchId: 'desk-switch' },
    { id: 'lobby-lamp', x: 492, y: 303, radius: 136, isOn: true, shootable: true, switchId: 'lobby-switch' },
    { id: 'service-lamp', x: 695, y: 613, radius: 155, isOn: true, shootable: true, switchId: 'service-switch' },
    { id: 'archives-lamp', x: 1055, y: 408, radius: 173, isOn: true, shootable: true, switchId: 'archives-switch' },
    { id: 'files-lamp', x: 1183, y: 204, radius: 121, isOn: true, shootable: true, switchId: 'files-switch' },
  ],
  lightSwitches: [
    { id: 'desk-switch', x: 214, y: 444, targetLightIds: ['key-desk-lamp'] },
    { id: 'lobby-switch', x: 544, y: 310, targetLightIds: ['lobby-lamp'] },
    { id: 'service-switch', x: 576, y: 645, targetLightIds: ['service-lamp'] },
    { id: 'archives-switch', x: 1008, y: 335, targetLightIds: ['archives-lamp'] },
    { id: 'files-switch', x: 1272, y: 200, targetLightIds: ['files-lamp'] },
  ],
  keycards: [{ x: 253, y: 450, color: 'YELLOW' }],
  guards: [
    patrol(350, [[331, 391], [331, 615], [184, 615], [331, 615]]),
    patrol(365, [[488, 299], [644, 390], [795, 435], [785, 240], [644, 240], [644, 390]]),
    patrol(370, [[778, 666], [778, 554], [632, 554], [632, 698]]),
    patrol(375, [[1211, 293], [1050, 293], [1050, 438], [904, 438], [1050, 438], [1211, 581]]),
  ],
  cameras: [
    { x: 836, y: 346, minAngle: 2.45, maxAngle: 4.12, phase: 0.3 },
    { x: 1269, y: 549, minAngle: 2.84, maxAngle: 4.28, phase: 0.2 },
  ],
  alarmPanels: [
    { x: 448, y: 505, wallSide: 'east' },
    { x: 1275, y: 359, wallSide: 'west' },
  ],
  objectives: [
    { id: 'unlock-archives', type: 'DOOR', doorId: 'archives', x: 823, y: 437, label: 'Find the Yellow Keycard · Unlock Archives' },
    { id: 'personnel-files', type: 'INTEL', x: 1216, y: 184, label: 'Download Personnel Files', holdTime: 2.25, requires: ['unlock-archives'] },
  ],
  extraction: { x: 170, y: 179, radius: 42 },
};
