import {
  crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1900, h: 1120 };
const yellowGate = [200, 312];
const coolantGate = [248, 360];
const storageGate = [700, 812];
const cyanGate = [520, 632];
const baySouth = [1188, 1300];
const coreGate = [360, 472];
const protoGate = [860, 972];
const hideGate = [860, 972];
const coreSouth = [1688, 1800];

export default {
  id: 'black-site-reactor',
  codeName: '06 // FOUNDRY WORKS',
  theme: 'foundry',
  corpseAwareness: true,
  briefing: 'Use Yellow clearance, hack the Coolant Relay, take Cyan from Storage, hack the Core, then pull the Prototype Drive. Hide bodies off the bay lanes.',
  parTime: 180,
  bounds,
  playerSpawn: { x: 172, y: 300, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(520, 100, 1220, [yellowGate]),
    ...verticalWall(980, 100, 1220, [cyanGate]),
    ...verticalWall(1500, 100, 1220, [coreGate, protoGate]),
    ...verticalWall(300, 784, 1220, [hideGate]),
    ...horizontalWall(444, 100, 520, [coolantGate]),
    ...horizontalWall(760, 544, 980, [storageGate]),
    ...horizontalWall(760, 1004, 1500, [baySouth]),
    ...horizontalWall(760, 1524, 2000, [coreSouth]),
    crate(300, 240),
    crate(680, 320), crate(820, 320),
    crate(700, 900),
    crate(1180, 280), crate(1320, 280), crate(1180, 420),
    crate(1280, 900),
    crate(1700, 520),
    crate(1860, 980),
  ],
  doors: [
    verticalDoor('coolant-access', 520, yellowGate, { locked: true, keyColor: 'YELLOW' }),
    horizontalDoor('receiving', 444, coolantGate),
    horizontalDoor('clearance-storage', 760, storageGate, { locked: true, opensAfter: 'coolant-relay', manualOnly: true }),
    verticalDoor('core-access', 980, cyanGate, { locked: true, keyColor: 'CYAN' }),
    horizontalDoor('foundry-south', 760, baySouth),
    verticalDoor('core-north', 1500, coreGate),
    verticalDoor('prototype-access', 1500, protoGate, { locked: true, opensAfter: 'central-core', manualOnly: true }),
    verticalDoor('hide-closet', 300, hideGate),
    horizontalDoor('core-south', 760, coreSouth, { locked: true, opensAfter: 'central-core', manualOnly: true }),
  ],
  lights: [
    { id: 'receiving-lamp', x: 292, y: 280, radius: 138, isOn: true, shootable: true, switchId: 'receiving-switch' },
    { id: 'dock-lamp', x: 292, y: 620, radius: 130, isOn: true, shootable: true, switchId: 'dock-switch' },
    { id: 'coolant-lamp', x: 760, y: 250, radius: 150, isOn: true, shootable: true, switchId: 'coolant-switch' },
    { id: 'relay-lamp', x: 760, y: 600, radius: 146, isOn: true, shootable: true, switchId: 'relay-switch' },
    { id: 'storage-lamp', x: 760, y: 980, radius: 132, isOn: true, shootable: true, switchId: 'storage-switch' },
    { id: 'bay-lamp', x: 1240, y: 320, radius: 168, isOn: true, shootable: true, switchId: 'bay-switch' },
    { id: 'bay-south-lamp', x: 1240, y: 980, radius: 150, isOn: true, shootable: true, switchId: 'bay-south-switch' },
    { id: 'core-lamp', x: 1700, y: 280, radius: 148, isOn: true, shootable: true, switchId: 'core-switch' },
    { id: 'prototype-lamp', x: 1740, y: 980, radius: 150, isOn: true, shootable: true, switchId: 'prototype-switch' },
  ],
  lightSwitches: [
    { id: 'receiving-switch', x: 512, y: 360, targetLightIds: ['receiving-lamp'] },
    { id: 'dock-switch', x: 512, y: 560, targetLightIds: ['dock-lamp'] },
    { id: 'coolant-switch', x: 552, y: 360, targetLightIds: ['coolant-lamp'] },
    { id: 'relay-switch', x: 552, y: 560, targetLightIds: ['relay-lamp'] },
    { id: 'storage-switch', x: 552, y: 900, targetLightIds: ['storage-lamp'] },
    { id: 'bay-switch', x: 1012, y: 680, targetLightIds: ['bay-lamp'] },
    { id: 'bay-south-switch', x: 1012, y: 900, targetLightIds: ['bay-south-lamp'] },
    { id: 'core-switch', x: 1532, y: 520, targetLightIds: ['core-lamp'] },
    { id: 'prototype-switch', x: 1532, y: 820, targetLightIds: ['prototype-lamp'] },
  ],
  keycards: [{ x: 400, y: 620, color: 'YELLOW' }, { x: 760, y: 1080, color: 'CYAN' }],
  guards: [
    patrol(365, [[420, 510], [420, 640], [300, 640], [300, 510]]),
    patrol(375, [[640, 280], [880, 280], [880, 600], [640, 600]]),
    patrol(380, [[640, 900], [880, 900], [880, 1120], [640, 1120]]),
    patrol(385, [[1120, 320], [1400, 320], [1400, 600], [1120, 600]]),
    patrol(390, [[1120, 900], [1400, 900], [1400, 1120], [1120, 1120]]),
    patrol(385, [[1660, 280], [1880, 280], [1880, 600], [1660, 600]]),
  ],
  cameras: [
    { x: 508, y: 220, minAngle: 2.32, maxAngle: 3.9, phase: 0.22 },
    { x: 968, y: 220, minAngle: 2.28, maxAngle: 3.88, phase: 0.48 },
    { x: 1240, y: 1208, minAngle: -2.58, maxAngle: -0.56, phase: 0.3 },
    { x: 1988, y: 560, minAngle: 2.42, maxAngle: 3.96, phase: 0.4 },
  ],
  alarmPanels: [
    { x: 548, y: 620, wallSide: 'east' },
    { x: 1008, y: 700, wallSide: 'east' },
    { x: 1992, y: 860, wallSide: 'west' },
  ],
  objectives: [
    { id: 'coolant-relay', type: 'HACK', x: 760, y: 180, label: 'Hack Coolant Relay', holdTime: 2.2 },
    { id: 'central-core', type: 'HACK', x: 1760, y: 180, label: 'Hack Central Core', holdTime: 2.8, requires: ['coolant-relay'] },
    { id: 'prototype-drive', type: 'INTEL', x: 1760, y: 1080, label: 'Prototype Drive', holdTime: 2.1, requires: ['central-core'] },
  ],
  extraction: { x: 1880, y: 1120, radius: 42 },
};
