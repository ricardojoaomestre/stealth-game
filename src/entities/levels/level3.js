import {
  crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1400, h: 900 };
const westSplit = 520;
const eastSplit = 1120;
const westNorth = [300, 420];
const westSouth = [700, 820];
const vault = [430, 550];
const cardGate = [240, 360];

export default {
  id: 'command-vault',
  codeName: '03 // RECORDS OFFICE',
  briefing: 'Collect the yellow keycard, unlock the records door, recover the intel, and extract.',
  parTime: 110,
  theme: 'office',
  corpseAwareness: false,
  bounds,
  playerSpawn: { x: 176, y: 360, angle: 0 },
  startingAmmo: { mag: 5, reserve: 4, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(westSplit, 100, 1000, [westNorth, westSouth]),
    ...verticalWall(eastSplit, 100, 1000, [vault]),
    ...horizontalWall(640, 100, 520, [cardGate]),
    crate(330, 210, 50, 46),
    crate(400, 500, 48, 44),
    crate(400, 860, 50, 46),
    crate(700, 240, 52, 46),
    crate(860, 700, 54, 48),
    crate(980, 280, 48, 44),
    crate(1288, 540, 50, 46),
  ],
  doors: [
    verticalDoor('west-north', westSplit, westNorth),
    verticalDoor('west-south', westSplit, westSouth),
    verticalDoor('records-vault', eastSplit, vault, { locked: true, keyColor: 'YELLOW' }),
    horizontalDoor('card-room', 640, cardGate),
  ],
  lights: [
    { id: 'lobby-lamp', x: 300, y: 360, radius: 142, isOn: true, shootable: true, switchId: 'lobby-switch' },
    { id: 'card-lamp', x: 300, y: 820, radius: 130, isOn: true, shootable: true, switchId: 'card-switch' },
    { id: 'hall-lamp', x: 820, y: 490, radius: 158, isOn: true, shootable: true, switchId: 'hall-switch' },
    { id: 'records-lamp', x: 1320, y: 300, radius: 150, isOn: true, shootable: true, switchId: 'records-switch' },
  ],
  lightSwitches: [
    { id: 'lobby-switch', x: 112, y: 360, targetLightIds: ['lobby-lamp'] },
    { id: 'card-switch', x: 112, y: 820, targetLightIds: ['card-lamp'] },
    { id: 'hall-switch', x: 556, y: 250, targetLightIds: ['hall-lamp'] },
    { id: 'records-switch', x: 1488, y: 220, targetLightIds: ['records-lamp'] },
  ],
  keycards: [{ x: 280, y: 820, color: 'YELLOW' }],
  guards: [
    patrol(350, [[360, 300, 0.7], [360, 470, 0.8], [220, 470, 0.7], [220, 300, 0.8]], { visionHalfAngle: 0.45 }),
    patrol(365, [[720, 520, 0.7], [960, 520, 0.9], [960, 760, 0.8], [720, 760, 0.7]], { visionHalfAngle: 0.47 }),
    patrol(370, [[1280, 620, 0.8], [1380, 620, 0.7], [1380, 840, 0.9], [1280, 840, 0.8]], { visionHalfAngle: 0.48 }),
  ],
  cameras: [
    { id: 'hall-cam', x: 1088, y: 300, minAngle: 1.05, maxAngle: 2.35, phase: 0.35 },
  ],
  alarmPanels: [
    { id: 'hall-panel', x: 1000, y: 112, wallSide: 'south', linkedCameraId: 'hall-cam' },
    { x: 549, y: 250, wallSide: 'east' },
  ],
  objectives: [
    { id: 'yellow-card', type: 'KEYCARD', keyColor: 'YELLOW', x: 280, y: 820, label: 'Yellow Card' },
    { id: 'case-file', type: 'INTEL', x: 1380, y: 196, label: 'Case File', holdTime: 1.5, requires: ['yellow-card'] },
  ],
  extraction: { x: 176, y: 196, radius: 42 },
};
