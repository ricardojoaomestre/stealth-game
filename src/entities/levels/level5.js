import {
  crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1650, h: 1040 };
const lobbyGate = [228, 340];
const loungeGate = [860, 972];
const officeGate = [700, 812];
const loungeDoor = [700, 812];
const closetGate = [860, 972];
const hideGate = [860, 972];
const redGate = [500, 612];
const suiteGate = [228, 340];
const vaultGate = [860, 972];

export default {
  id: 'executive-wing',
  codeName: '05 // EXECUTIVE FLOOR',
  theme: 'embassy',
  corpseAwareness: true,
  briefing: 'Take the lieutenant’s Red Keycard, pass the red door, and hack the Mainframe. Patrols cross the kill lanes, so stash bodies in the side rooms.',
  parTime: 150,
  bounds,
  playerSpawn: { x: 172, y: 300, angle: 0 },
  startingAmmo: { mag: 4, reserve: 0, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(480, 100, 1140, [lobbyGate, loungeGate]),
    ...verticalWall(1100, 100, 1140, [redGate]),
    ...verticalWall(300, 784, 1140, [closetGate]),
    ...verticalWall(860, 784, 1140, [hideGate]),
    ...verticalWall(1480, 100, 444, [suiteGate]),
    ...verticalWall(1480, 784, 1140, [vaultGate]),
    ...horizontalWall(444, 504, 1100, [officeGate]),
    ...horizontalWall(760, 504, 1100, [loungeDoor]),
    crate(640, 240), crate(700, 240),
    crate(860, 560),
    crate(640, 1000),
    crate(1280, 240),
    crate(1600, 560),
  ],
  doors: [
    verticalDoor('lobby', 480, lobbyGate),
    verticalDoor('lounge-west', 480, loungeGate),
    horizontalDoor('north-office', 444, officeGate),
    horizontalDoor('south-lounge', 760, loungeDoor),
    verticalDoor('lounge-closet', 300, closetGate),
    verticalDoor('lounge-hide', 860, hideGate),
    verticalDoor('mainframe-access', 1100, redGate, { locked: true, keyColor: 'RED' }),
    verticalDoor('east-suite', 1480, suiteGate),
    verticalDoor('east-vault', 1480, vaultGate),
  ],
  lights: [
    { id: 'lobby-lamp', x: 292, y: 300, radius: 136, isOn: true, shootable: true, switchId: 'lobby-switch' },
    { id: 'gallery-lamp', x: 292, y: 620, radius: 128, isOn: true, shootable: true, switchId: 'gallery-switch' },
    { id: 'office-lamp', x: 780, y: 250, radius: 150, isOn: true, shootable: true, switchId: 'office-switch' },
    { id: 'hall-lamp', x: 780, y: 600, radius: 154, isOn: true, shootable: true, switchId: 'hall-switch' },
    { id: 'lounge-lamp', x: 620, y: 960, radius: 132, isOn: true, shootable: true, switchId: 'lounge-switch' },
    { id: 'secure-lamp', x: 1288, y: 560, radius: 158, isOn: true, shootable: true, switchId: 'secure-switch' },
    { id: 'mainframe-lamp', x: 1620, y: 280, radius: 136, isOn: true, shootable: true, switchId: 'mainframe-switch' },
  ],
  lightSwitches: [
    { id: 'lobby-switch', x: 472, y: 368, targetLightIds: ['lobby-lamp'] },
    { id: 'gallery-switch', x: 472, y: 560, targetLightIds: ['gallery-lamp'] },
    { id: 'office-switch', x: 512, y: 380, targetLightIds: ['office-lamp'] },
    { id: 'hall-switch', x: 512, y: 560, targetLightIds: ['hall-lamp'] },
    { id: 'lounge-switch', x: 512, y: 820, targetLightIds: ['lounge-lamp'] },
    { id: 'secure-switch', x: 1132, y: 640, targetLightIds: ['secure-lamp'] },
    { id: 'mainframe-switch', x: 1742, y: 248, targetLightIds: ['mainframe-lamp'] },
  ],
  guards: [
    patrol(355, [[400, 500], [400, 680], [280, 680], [280, 500]]),
    patrol(370, [[620, 250], [980, 250], [980, 360], [620, 360]]),
    patrol(385, [[640, 580], [980, 580], [980, 700], [640, 700]], { rank: 'LIEUTENANT', carriesKey: 'RED' }),
    patrol(375, [[640, 900], [710, 900], [710, 1080], [640, 1080]]),
    patrol(380, [[1280, 560], [1400, 560], [1400, 720], [1200, 720], [1200, 400]]),
  ],
  cameras: [
    { x: 1080, y: 250, minAngle: 2.28, maxAngle: 3.92, phase: 0.18 },
    { x: 760, y: 1116, minAngle: -2.62, maxAngle: -0.52, phase: 0.5 },
    { x: 1732, y: 560, minAngle: 2.38, maxAngle: 3.94, phase: 0.36 },
  ],
  alarmPanels: [
    { x: 1092, y: 700, wallSide: 'west' },
    { x: 1742, y: 860, wallSide: 'west' },
  ],
  objectives: [
    { id: 'red-clearance', type: 'KEYCARD', keyColor: 'RED', x: 810, y: 640, label: 'Red Card' },
    { id: 'mainframe', type: 'HACK', x: 1624, y: 196, label: 'Hack Mainframe', holdTime: 2.6, requires: ['red-clearance'] },
  ],
  extraction: { x: 176, y: 176, radius: 42 },
};
