import { patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1320, h: 720 };
const upperGate = [221, 336], lowerGate = [610, 721], redGate = [435, 545];

export default {
  id: 'executive-wing',
  codeName: '05 // EXECUTIVE WING',
  briefing: 'Recover the lieutenant’s Red Keycard and hack the Mainframe. Four rounds and two coins: make them count.',
  parTime: 125,
  bounds,
  playerSpawn: { x: 161, y: 283, angle: 0 },
  startingAmmo: { mag: 4, reserve: 0, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(427, 100, 820, [upperGate, lowerGate]),
    ...verticalWall(967, 100, 820, [redGate]),
    { x: 224, y: 335, w: 35, h: 155 },
    { x: 100, y: 538, w: 195, h: 29 },
    { x: 538, y: 220, w: 160, h: 31 },
    { x: 657, y: 364, w: 37, h: 163 },
    { x: 797, y: 562, w: 35, h: 142 },
    { x: 515, y: 547, w: 92, h: 31 },
    { x: 835, y: 202, w: 33, h: 124 },
    { x: 991, y: 342, w: 198, h: 25 },
    { x: 1095, y: 581, w: 159, h: 33 },
    { x: 1264, y: 402, w: 39, h: 119 },
  ],
  doors: [
    verticalDoor('executive-north', 427, upperGate),
    verticalDoor('executive-south', 427, lowerGate),
    verticalDoor('mainframe-access', 967, redGate, { locked: true, keyColor: 'RED' }),
  ],
  guards: [
    patrol(355, [[349, 351], [349, 670], [176, 670], [349, 670]]),
    patrol(370, [[480, 298], [755, 298], [755, 176], [490, 176]]),
    patrol(385, [[760, 451], [904, 451], [904, 742], [700, 742], [700, 562]], { rank: 'LIEUTENANT', carriesKey: 'RED' }),
    patrol(375, [[477, 659], [752, 659], [752, 561], [636, 561], [636, 719]]),
    patrol(380, [[1147, 461], [1036, 461], [1036, 716], [1340, 716], [1340, 548], [1213, 548]]),
  ],
  cameras: [
    { x: 944, y: 137, minAngle: 1.66, maxAngle: 2.98, phase: 0.1 },
    { x: 695, y: 805, minAngle: -2.57, maxAngle: -0.55, phase: 0.55 },
    { x: 1409, y: 552, minAngle: 2.42, maxAngle: 3.92, phase: 0.4 },
  ],
  alarmPanels: [
    { x: 956, y: 375, wallSide: 'west' },
    { x: 1415, y: 665, wallSide: 'west' },
  ],
  objectives: [
    { id: 'red-clearance', type: 'KEYCARD', keyColor: 'RED', x: 765, y: 451, label: 'Obtain the Lieutenant’s Red Keycard' },
    { id: 'mainframe', type: 'SABOTAGE', x: 1346, y: 275, label: 'Hack Mainframe · Red Door', holdTime: 2.6, requires: ['red-clearance'] },
  ],
  extraction: { x: 170, y: 180, radius: 42 },
};
