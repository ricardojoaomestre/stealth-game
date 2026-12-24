import {
  crate, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1180, h: 800 };
const split = 600;
const northGate = [280, 400];
const southGate = [640, 760];

export default {
  id: 'perimeter-breach',
  codeName: '01 // LOADING DOCK',
  briefing: 'Use the lights and the door, recover the case, and leave.',
  parTime: 70,
  theme: 'dock',
  corpseAwareness: false,
  bounds,
  playerSpawn: { x: 176, y: 430, angle: 0 },
  startingAmmo: { mag: 6, reserve: 6, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(split, 100, 900, [northGate, southGate]),
    crate(248, 236, 52, 52),
    crate(392, 218, 48, 44),
    crate(400, 500, 56, 50),
    crate(228, 708, 50, 52),
    crate(430, 760, 54, 46),
    crate(820, 248, 52, 48),
    crate(980, 528, 54, 48),
    crate(848, 708, 52, 46),
    crate(1124, 392, 48, 48),
  ],
  doors: [
    verticalDoor('dock-north', split, northGate),
    verticalDoor('dock-south', split, southGate),
  ],
  lights: [
    { id: 'apron-lamp', x: 390, y: 430, radius: 150, isOn: true, shootable: true, switchId: 'apron-switch' },
    { id: 'floor-lamp', x: 930, y: 450, radius: 160, isOn: true, shootable: true, switchId: 'floor-switch' },
    { id: 'case-lamp', x: 1148, y: 230, radius: 132, isOn: true, shootable: true, switchId: 'case-switch' },
  ],
  lightSwitches: [
    { id: 'apron-switch', x: 112, y: 430, targetLightIds: ['apron-lamp'] },
    { id: 'floor-switch', x: 636, y: 530, targetLightIds: ['floor-lamp'] },
    { id: 'case-switch', x: 1268, y: 200, targetLightIds: ['case-lamp'] },
  ],
  guards: [
    patrol(345, [[340, 520, 0.8], [340, 800, 1], [196, 800, 0.7], [196, 560, 0.8]], { visionHalfAngle: 0.45 }),
    patrol(355, [[860, 540, 0.7], [1100, 540, 0.9], [1100, 800, 0.8], [860, 800, 0.7]], { visionHalfAngle: 0.46 }),
  ],
  cameras: [],
  alarmPanels: [{ x: 629, y: 470, wallSide: 'east' }],
  objectives: [{ id: 'intel-case', type: 'INTEL', x: 1180, y: 188, label: 'Intel Case', holdTime: 1.5 }],
  extraction: { x: 176, y: 204, radius: 42 },
};
