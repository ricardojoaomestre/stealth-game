import {
  crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall,
} from './layout.js';

const bounds = { x: 100, y: 100, w: 1500, h: 980 };
const lobbyGate = [220, 332];
const recordsEast = [820, 932];
const recordsGate = [248, 360];
const closetGate = [860, 972];
const officeGate = [700, 812];
const hideGate = [860, 972];
const archiveGate = [360, 472];
const filesGate = [196, 308];
const archiveSouth = [1188, 1300];
const vaultGate = [860, 972];

export default {
  id: 'security-archives',
  codeName: '04 // SECURITY ARCHIVES',
  theme: 'office',
  corpseAwareness: true,
  briefing: 'Take the Yellow Keycard from Records, unlock Archives, and download the Personnel Files. Hide bodies off the patrol lanes.',
  parTime: 130,
  bounds,
  playerSpawn: { x: 172, y: 292, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 3 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(500, 100, 1080, [lobbyGate, recordsEast]),
    ...verticalWall(300, 724, 1080, [closetGate]),
    ...verticalWall(1040, 100, 1080, [archiveGate]),
    ...verticalWall(1320, 100, 704, [filesGate]),
    ...verticalWall(800, 724, 1080, [hideGate]),
    ...verticalWall(1400, 724, 1080, [vaultGate]),
    ...horizontalWall(700, 100, 500, [recordsGate]),
    ...horizontalWall(700, 524, 1040, [officeGate]),
    ...horizontalWall(700, 1064, 1600, [archiveSouth]),
    crate(648, 248), crate(708, 248), crate(648, 316),
    crate(880, 520),
    crate(1164, 236),
    crate(1548, 1020),
  ],
  doors: [
    verticalDoor('lobby', 500, lobbyGate),
    verticalDoor('records-east', 500, recordsEast),
    horizontalDoor('records', 700, recordsGate),
    verticalDoor('records-closet', 300, closetGate),
    horizontalDoor('office-service', 700, officeGate),
    verticalDoor('service-hide', 800, hideGate),
    verticalDoor('archives', 1040, archiveGate, { locked: true, keyColor: 'YELLOW' }),
    verticalDoor('files', 1320, filesGate),
    horizontalDoor('archive-south', 700, archiveSouth),
    verticalDoor('archive-vault', 1400, vaultGate),
  ],
  lights: [
    { id: 'reception-lamp', x: 292, y: 292, radius: 138, isOn: true, shootable: true, switchId: 'reception-switch' },
    { id: 'records-lamp', x: 412, y: 900, radius: 132, isOn: true, shootable: true, switchId: 'records-switch' },
    { id: 'office-lamp', x: 780, y: 300, radius: 156, isOn: true, shootable: true, switchId: 'office-switch' },
    { id: 'desk-lamp', x: 860, y: 610, radius: 128, isOn: true, shootable: true, switchId: 'desk-switch' },
    { id: 'service-lamp', x: 640, y: 900, radius: 140, isOn: true, shootable: true, switchId: 'service-switch' },
    { id: 'archives-lamp', x: 1180, y: 400, radius: 150, isOn: true, shootable: true, switchId: 'archives-switch' },
    { id: 'files-lamp', x: 1464, y: 248, radius: 132, isOn: true, shootable: true, switchId: 'files-switch' },
  ],
  lightSwitches: [
    { id: 'reception-switch', x: 492, y: 360, targetLightIds: ['reception-lamp'] },
    { id: 'records-switch', x: 492, y: 780, targetLightIds: ['records-lamp'] },
    { id: 'office-switch', x: 532, y: 360, targetLightIds: ['office-lamp'] },
    { id: 'desk-switch', x: 1032, y: 540, targetLightIds: ['desk-lamp'] },
    { id: 'service-switch', x: 532, y: 780, targetLightIds: ['service-lamp'] },
    { id: 'archives-switch', x: 1072, y: 520, targetLightIds: ['archives-lamp'] },
    { id: 'files-switch', x: 1352, y: 340, targetLightIds: ['files-lamp'] },
  ],
  keycards: [{ x: 412, y: 980, color: 'YELLOW' }],
  guards: [
    patrol(350, [[420, 500], [420, 620], [300, 620], [300, 500]]),
    patrol(365, [[620, 300], [900, 300], [980, 620], [620, 560]]),
    patrol(370, [[660, 840], [660, 1000], [740, 1000], [740, 840]]),
    patrol(375, [[1180, 300], [1180, 560], [1288, 560], [1288, 300]]),
  ],
  cameras: [
    { x: 1028, y: 220, minAngle: 2.35, maxAngle: 3.95, phase: 0.28 },
    { x: 1308, y: 500, minAngle: 2.42, maxAngle: 3.88, phase: 0.42 },
  ],
  alarmPanels: [
    { x: 1068, y: 620, wallSide: 'east' },
    { x: 1592, y: 360, wallSide: 'west' },
  ],
  objectives: [
    { id: 'unlock-archives', type: 'DOOR', doorId: 'archives', x: 1008, y: 416, label: 'Unlock Archives' },
    { id: 'personnel-files', type: 'INTEL', x: 1472, y: 196, label: 'Personnel Files', holdTime: 2.25, requires: ['unlock-archives'] },
  ],
  extraction: { x: 176, y: 176, radius: 42 },
};
