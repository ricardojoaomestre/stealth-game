import { crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1500, h: 960 };
const scanGap = [468, 596];
const westOffice = [220, 348], eastOffice = [1100, 1228];
const westSouth = [560, 688], eastSouth = [1100, 1228];

export default {
  id: 'checkpoint-sweep',
  codeName: '09 // CHECKPOINT',
  briefing: 'Drop your weapon, pass the metal detector, collect the intel, and extract unarmed.',
  parTime: 150,
  theme: 'checkpoint',
  corpseAwareness: true,
  requireUnarmedExtract: true,
  bounds,
  playerSpawn: { x: 180, y: 530, angle: 0 },
  startingAmmo: { mag: 5, reserve: 1, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(800, 100, 1060, [scanGap]),
    ...horizontalWall(400, 100, 800, [westOffice]),
    ...horizontalWall(400, 824, 1600, [eastOffice]),
    ...horizontalWall(720, 100, 800, [westSouth]),
    ...horizontalWall(720, 824, 1600, [eastSouth]),
    crate(280, 560, 44, 42),
    crate(620, 620, 46, 40),
    crate(1080, 560, 48, 44),
    crate(1380, 620, 42, 46),
  ],
  doors: [
    horizontalDoor('west-office', 400, westOffice),
    horizontalDoor('east-office', 400, eastOffice),
    horizontalDoor('west-lockup', 720, westSouth),
    horizontalDoor('east-lockup', 720, eastSouth),
  ],
  metalDetectors: [
    { id: 'scan-gate', x: 788, y: 456, w: 48, h: 152 },
  ],
  lights: [
    { id: 'west-hall-lamp', x: 280, y: 530, radius: 148, isOn: true, shootable: true, switchId: 'west-hall-switch' },
    { id: 'west-office-lamp', x: 300, y: 230, radius: 130, isOn: true, shootable: true, switchId: 'west-office-switch' },
    { id: 'west-lockup-lamp', x: 300, y: 880, radius: 132, isOn: true, shootable: true, switchId: 'west-lockup-switch' },
    { id: 'gate-lamp', x: 700, y: 530, radius: 126, isOn: true, shootable: true, switchId: 'gate-switch' },
    { id: 'east-hall-lamp', x: 1100, y: 530, radius: 156, isOn: true, shootable: true, switchId: 'east-hall-switch' },
    { id: 'intel-lamp', x: 1400, y: 230, radius: 136, isOn: true, shootable: true, switchId: 'intel-switch' },
    { id: 'extract-lamp', x: 1420, y: 880, radius: 140, isOn: true, shootable: true, switchId: 'extract-switch' },
  ],
  lightSwitches: [
    { id: 'west-hall-switch', x: 168, y: 450, targetLightIds: ['west-hall-lamp'] },
    { id: 'west-office-switch', x: 168, y: 180, targetLightIds: ['west-office-lamp'] },
    { id: 'west-lockup-switch', x: 168, y: 800, targetLightIds: ['west-lockup-lamp'] },
    { id: 'gate-switch', x: 740, y: 470, targetLightIds: ['gate-lamp'] },
    { id: 'east-hall-switch', x: 860, y: 450, targetLightIds: ['east-hall-lamp'] },
    { id: 'intel-switch', x: 1568, y: 180, targetLightIds: ['intel-lamp'] },
    { id: 'extract-switch', x: 1568, y: 800, targetLightIds: ['extract-lamp'] },
  ],
  guards: [
    patrol(345, [[300, 500], [500, 500], [500, 620], [300, 620]]),
    patrol(355, [[300, 240], [500, 240], [500, 320], [300, 320]]),
    patrol(360, [[300, 860], [480, 860], [480, 980], [300, 980]]),
    patrol(370, [[1280, 540], [1460, 540], [1460, 680], [1280, 680]]),
    patrol(375, [[1400, 290], [1280, 290], [1280, 340]]),
    patrol(365, [[1420, 880], [1280, 880], [1280, 980], [1420, 980]]),
  ],
  cameras: [
    { x: 776, y: 440, minAngle: 1.7, maxAngle: 2.95, phase: 0.2 },
    { x: 840, y: 624, minAngle: -2.95, maxAngle: -1.7, phase: 0.55 },
    { x: 1588, y: 530, minAngle: 2.55, maxAngle: 3.85, phase: 0.35 },
  ],
  alarmPanels: [
    { x: 792, y: 620, wallSide: 'west' },
    { x: 832, y: 620, wallSide: 'east' },
    { x: 1592, y: 700, wallSide: 'west' },
  ],
  objectives: [
    { id: 'checkpoint-intel', type: 'INTEL', x: 1400, y: 220, label: 'Collect intel', holdTime: 1.8 },
  ],
  extraction: { x: 1440, y: 900, radius: 42 },
};
