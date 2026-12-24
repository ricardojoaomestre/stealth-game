import { crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1600, h: 1000 };
const westNorth = [208, 328], westSouth = [804, 924];
const blockNorth = [248, 368], blockSouth = [844, 964];
const cellGate = [268, 396], aisleGate = [1048, 1176];

export default {
  id: 'detention-rescue',
  codeName: '07 // DETENTION BLOCK',
  briefing: 'Find the Yellow keycard, open the holding cell, free the hostage, and escort them to extraction.',
  parTime: 160,
  theme: 'detention',
  corpseAwareness: true,
  bounds,
  playerSpawn: { x: 176, y: 900, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(400, 100, 1100, [westNorth, westSouth]),
    ...verticalWall(780, 100, 1100, [blockNorth, blockSouth]),
    ...verticalWall(1320, 100, 624, [cellGate]),
    ...horizontalWall(600, 804, 1700, [aisleGate]),
    crate(250, 430, 48, 42),
    crate(560, 520, 46, 46),
    crate(980, 430, 44, 44),
    crate(1120, 760, 50, 42),
    crate(1480, 860, 46, 48),
  ],
  doors: [
    verticalDoor('west-north', 400, westNorth),
    verticalDoor('west-south', 400, westSouth),
    verticalDoor('block-north', 780, blockNorth),
    verticalDoor('block-south', 780, blockSouth),
    verticalDoor('holding-cell', 1320, cellGate, { locked: true, keyColor: 'YELLOW' }),
    horizontalDoor('cell-aisle', 600, aisleGate),
  ],
  lights: [
    { id: 'extract-lamp', x: 250, y: 210, radius: 138, isOn: true, shootable: true, switchId: 'extract-switch' },
    { id: 'west-lamp', x: 250, y: 620, radius: 146, isOn: true, shootable: true, switchId: 'west-switch' },
    { id: 'corridor-lamp', x: 590, y: 340, radius: 150, isOn: true, shootable: true, switchId: 'corridor-switch' },
    { id: 'corridor-south-lamp', x: 590, y: 860, radius: 148, isOn: true, shootable: true, switchId: 'corridor-south-switch' },
    { id: 'aisle-lamp', x: 1080, y: 300, radius: 154, isOn: true, shootable: true, switchId: 'aisle-switch' },
    { id: 'cell-lamp', x: 1510, y: 300, radius: 142, isOn: true, shootable: true, switchId: 'cell-switch' },
    { id: 'holding-lamp', x: 1100, y: 860, radius: 160, isOn: true, shootable: true, switchId: 'holding-switch' },
    { id: 'south-east-lamp', x: 1560, y: 780, radius: 150, isOn: true, shootable: true, switchId: 'south-east-switch' },
  ],
  lightSwitches: [
    { id: 'extract-switch', x: 168, y: 148, targetLightIds: ['extract-lamp'] },
    { id: 'west-switch', x: 168, y: 520, targetLightIds: ['west-lamp'] },
    { id: 'corridor-switch', x: 444, y: 300, targetLightIds: ['corridor-lamp'] },
    { id: 'corridor-south-switch', x: 444, y: 860, targetLightIds: ['corridor-south-lamp'] },
    { id: 'aisle-switch', x: 828, y: 300, targetLightIds: ['aisle-lamp'] },
    { id: 'cell-switch', x: 1296, y: 430, targetLightIds: ['cell-lamp'] },
    { id: 'holding-switch', x: 860, y: 780, targetLightIds: ['holding-lamp'] },
    { id: 'south-east-switch', x: 1668, y: 820, targetLightIds: ['south-east-lamp'] },
  ],
  keycards: [{ x: 1040, y: 250, color: 'YELLOW' }],
  hostages: [{ id: 'cell-hostage', x: 1510, y: 250 }],
  guards: [
    patrol(345, [[250, 500], [250, 760], [250, 500]]),
    patrol(360, [[590, 280], [590, 820], [590, 640]]),
    patrol(370, [[1040, 280], [1180, 280], [1180, 460], [1080, 460]]),
    patrol(365, [[1040, 820], [1500, 820], [1500, 1000], [1040, 1000]]),
    patrol(375, [[1180, 430], [1080, 430], [1080, 340]]),
  ],
  cameras: [
    { x: 444, y: 520, minAngle: -0.55, maxAngle: 0.55, phase: 0.2 },
    { x: 824, y: 180, minAngle: 0.15, maxAngle: 1.45, phase: 0.45 },
    { x: 1300, y: 500, minAngle: 2.35, maxAngle: 3.85, phase: 0.3 },
  ],
  alarmPanels: [
    { x: 432, y: 360, wallSide: 'east' },
    { x: 812, y: 400, wallSide: 'east' },
    { x: 1692, y: 520, wallSide: 'west' },
  ],
  objectives: [
    { id: 'free-hostage', type: 'RESCUE', hostageId: 'cell-hostage', x: 1510, y: 250, label: 'Free the hostage' },
  ],
  extraction: { x: 176, y: 190, radius: 42 },
};
