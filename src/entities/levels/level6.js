import { patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1680, h: 750 };
const yellowGate = [419, 535], cyanGate = [586, 704], storageGate = [226, 340], prototypeGate = [293, 410];

export default {
  id: 'black-site-reactor',
  codeName: '06 // BLACK SITE REACTOR',
  briefing: 'Use Yellow clearance to reach the coolant relay. Recover Cyan clearance beyond it, hack the Central Core, and retrieve the Prototype Drive.',
  parTime: 155,
  bounds,
  playerSpawn: { x: 157, y: 270, angle: 0 },
  startingAmmo: { mag: 5, reserve: 1, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(429, 100, 850, [yellowGate]),
    ...verticalWall(965, 100, 850, [cyanGate]),
    ...verticalWall(1414, 100, 850, [prototypeGate]),
    ...verticalWall(729, 100, 414, [storageGate]),
    { x: 729, y: 414, w: 236, h: 24 },
    { x: 229, y: 276, w: 106, h: 28 },
    { x: 275, y: 481, w: 37, h: 123 },
    { x: 530, y: 325, w: 35, h: 145 },
    { x: 542, y: 619, w: 152, h: 30 },
    { x: 786, y: 541, w: 41, h: 143 },
    { x: 829, y: 209, w: 85, h: 29 },
    { x: 1008, y: 394, w: 161, h: 30 },
    { x: 1164, y: 586, w: 36, h: 131 },
    { x: 1239, y: 302, w: 35, h: 143 },
    { x: 1283, y: 522, w: 131, h: 30 },
    { x: 1507, y: 431, w: 155, h: 30 },
    { x: 1624, y: 556, w: 39, h: 116 },
  ],
  doors: [
    verticalDoor('coolant-access', 429, yellowGate, { locked: true, keyColor: 'YELLOW' }),
    verticalDoor('clearance-storage', 729, storageGate, { locked: true, opensAfter: 'coolant-relay', manualOnly: true }),
    verticalDoor('core-access', 965, cyanGate, { locked: true, keyColor: 'CYAN' }),
    verticalDoor('prototype-access', 1414, prototypeGate, { locked: true, opensAfter: 'central-core', manualOnly: true }),
  ],
  keycards: [{ x: 281, y: 274, color: 'YELLOW' }, { x: 869, y: 240, color: 'CYAN' }],
  guards: [
    patrol(365, [[362, 351], [362, 717], [178, 717], [178, 445]]),
    patrol(375, [[645, 370], [645, 531], [741, 531], [741, 759], [486, 759], [486, 531], [645, 531]]),
    patrol(380, [[909, 769], [909, 479], [744, 479], [744, 769]]),
    patrol(385, [[1051, 551], [1216, 551], [1216, 455], [1362, 455], [1362, 188], [1063, 188], [1063, 343]]),
    patrol(390, [[1364, 731], [1229, 731], [1229, 787], [1039, 787], [1039, 645]]),
    patrol(385, [[1692, 389], [1471, 389], [1471, 529], [1711, 529], [1711, 700], [1478, 700], [1478, 529]]),
  ],
  cameras: [
    { x: 945, y: 450, minAngle: 1.94, maxAngle: 3.13, phase: 0.25 },
    { x: 708, y: 171, minAngle: 1.65, maxAngle: 2.85, phase: 0.48 },
    { x: 1401, y: 741, minAngle: 2.87, maxAngle: 4.25, phase: 0.28 },
    { x: 1769, y: 267, minAngle: 2.6, maxAngle: 3.94, phase: 0.37 },
  ],
  alarmPanels: [
    { x: 458, y: 275, wallSide: 'east' },
    { x: 994, y: 520, wallSide: 'east' },
    { x: 1775, y: 586, wallSide: 'west' },
  ],
  objectives: [
    { id: 'coolant-relay', type: 'SABOTAGE', x: 630, y: 146, label: 'Sabotage Coolant Relay · Yellow Clearance', holdTime: 2.2 },
    { id: 'central-core', type: 'SABOTAGE', x: 1334, y: 167, label: 'Get Cyan Clearance in Storage · Hack Central Core', holdTime: 2.8, requires: ['coolant-relay'] },
    { id: 'prototype-drive', type: 'INTEL', x: 1663, y: 178, label: 'Retrieve Prototype Drive', holdTime: 2.1, requires: ['central-core'] },
  ],
  extraction: { x: 1695, y: 773, radius: 42 },
};
