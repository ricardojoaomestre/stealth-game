import {
  crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1300, h: 860 };
const lobby = 450;
const records = 1000;
const lobbyGate = [400, 520];
const recordsGate = [400, 520];
const northOffice = [640, 760];
const southOffice = [640, 760];

export default {
  id: 'surveillance-wing',
  codeName: '02 // SURVEILLANCE OFFICES',
  briefing: 'Time the camera or disable it at the panel, recover the intel, and extract.',
  parTime: 90,
  theme: 'office',
  corpseAwareness: false,
  bounds,
  playerSpawn: { x: 176, y: 460, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(lobby, 100, 960, [lobbyGate]),
    ...verticalWall(records, 100, 960, [recordsGate]),
    ...horizontalWall(360, 474, 1000, [northOffice]),
    ...horizontalWall(640, 474, 1000, [southOffice]),
    crate(248, 280, 48, 44),
    crate(300, 700, 50, 46),
    crate(820, 200, 52, 44),
    crate(900, 210, 48, 44),
    crate(560, 760, 50, 46),
    crate(860, 760, 48, 44),
    crate(1248, 430, 50, 46),
  ],
  doors: [
    verticalDoor('lobby-gate', lobby, lobbyGate),
    verticalDoor('records-gate', records, recordsGate),
    horizontalDoor('north-office', 360, northOffice),
    horizontalDoor('south-office', 640, southOffice),
  ],
  lights: [
    { id: 'lobby-lamp', x: 280, y: 460, radius: 140, isOn: true, shootable: true, switchId: 'lobby-switch' },
    { id: 'hall-lamp', x: 760, y: 512, radius: 148, isOn: true, shootable: true, switchId: 'hall-switch' },
    { id: 'office-lamp', x: 700, y: 230, radius: 128, isOn: true, shootable: true, switchId: 'office-switch' },
    { id: 'records-lamp', x: 1220, y: 340, radius: 150, isOn: true, shootable: true, switchId: 'records-switch' },
  ],
  lightSwitches: [
    { id: 'lobby-switch', x: 112, y: 460, targetLightIds: ['lobby-lamp'] },
    { id: 'hall-switch', x: 520, y: 548, targetLightIds: ['hall-lamp'] },
    { id: 'office-switch', x: 486, y: 220, targetLightIds: ['office-lamp'] },
    { id: 'records-switch', x: 1388, y: 220, targetLightIds: ['records-lamp'] },
  ],
  guards: [
    patrol(350, [[620, 850, 0.7], [900, 850, 0.9], [900, 900, 0.8], [620, 900, 0.7]], { visionHalfAngle: 0.46 }),
    patrol(360, [[1188, 560, 0.8], [1290, 560, 0.7], [1290, 800, 0.9], [1188, 800, 0.7]], { visionHalfAngle: 0.47 }),
  ],
  cameras: [
    { id: 'office-cam', x: 760, y: 396, minAngle: 0.42, maxAngle: 2.72, phase: 0.18 },
  ],
  alarmPanels: [
    { id: 'office-panel', x: 560, y: 348, wallSide: 'north', linkedCameraId: 'office-cam' },
    { x: 1029, y: 300, wallSide: 'east' },
  ],
  objectives: [{ id: 'patrol-log', type: 'INTEL', x: 1288, y: 188, label: 'Patrol Log', holdTime: 1.5 }],
  extraction: { x: 176, y: 204, radius: 42 },
};
