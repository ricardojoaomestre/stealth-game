import { crate, horizontalDoor, horizontalWall, patrol, perimeter, verticalDoor, verticalWall } from './layout.js';

const bounds = { x: 100, y: 100, w: 1700, h: 1040 };
const lobbyNorth = [196, 316], lobbySouth = [800, 920];
const officeNorth = [236, 356], officeSouth = [820, 940];
const suiteGate = [280, 408], galleryGate = [500, 628];
const serviceGate = [1508, 1636];

export default {
  id: 'embassy-vip',
  codeName: '08 // EMBASSY SUITE',
  briefing: 'Infiltrate the embassy suite and stop the VIP before they can flee to the panic lounge.',
  parTime: 170,
  theme: 'embassy',
  corpseAwareness: true,
  bounds,
  playerSpawn: { x: 176, y: 640, angle: 0 },
  startingAmmo: { mag: 5, reserve: 2, coins: 2 },
  walls: [
    ...perimeter(bounds),
    ...verticalWall(460, 100, 1140, [lobbyNorth, lobbySouth]),
    ...verticalWall(920, 100, 1140, [officeNorth, officeSouth]),
    ...verticalWall(1280, 100, 680, [suiteGate]),
    ...verticalWall(1280, 704, 1140, []),
    ...horizontalWall(680, 1304, 1800, [serviceGate]),
    ...horizontalWall(500, 484, 920, [galleryGate]),
    crate(250, 380, 46, 42),
    crate(680, 280, 50, 40),
    crate(700, 860, 44, 46),
    crate(1100, 300, 48, 44),
    crate(1540, 900, 46, 42),
  ],
  doors: [
    verticalDoor('lobby-north', 460, lobbyNorth),
    verticalDoor('lobby-south', 460, lobbySouth),
    verticalDoor('office-north', 920, officeNorth),
    verticalDoor('office-south', 920, officeSouth),
    verticalDoor('suite-entry', 1280, suiteGate),
    horizontalDoor('office-gallery', 500, galleryGate),
    horizontalDoor('service-exit', 680, serviceGate),
  ],
  lights: [
    { id: 'extract-lamp', x: 250, y: 220, radius: 136, isOn: true, shootable: true, switchId: 'extract-switch' },
    { id: 'lobby-lamp', x: 260, y: 640, radius: 150, isOn: true, shootable: true, switchId: 'lobby-switch' },
    { id: 'office-lamp', x: 760, y: 240, radius: 148, isOn: true, shootable: true, switchId: 'office-switch' },
    { id: 'records-lamp', x: 700, y: 760, radius: 154, isOn: true, shootable: true, switchId: 'records-switch' },
    { id: 'gallery-lamp', x: 1100, y: 240, radius: 152, isOn: true, shootable: true, switchId: 'gallery-switch' },
    { id: 'south-gallery-lamp', x: 1100, y: 900, radius: 150, isOn: true, shootable: true, switchId: 'south-gallery-switch' },
    { id: 'suite-lamp', x: 1560, y: 300, radius: 158, isOn: true, shootable: true, switchId: 'suite-switch' },
    { id: 'lounge-lamp', x: 1620, y: 980, radius: 154, isOn: true, shootable: true, switchId: 'lounge-switch' },
  ],
  lightSwitches: [
    { id: 'extract-switch', x: 168, y: 148, targetLightIds: ['extract-lamp'] },
    { id: 'lobby-switch', x: 168, y: 540, targetLightIds: ['lobby-lamp'] },
    { id: 'office-switch', x: 508, y: 280, targetLightIds: ['office-lamp'] },
    { id: 'records-switch', x: 508, y: 760, targetLightIds: ['records-lamp'] },
    { id: 'gallery-switch', x: 968, y: 280, targetLightIds: ['gallery-lamp'] },
    { id: 'south-gallery-switch', x: 968, y: 900, targetLightIds: ['south-gallery-lamp'] },
    { id: 'suite-switch', x: 1324, y: 250, targetLightIds: ['suite-lamp'] },
    { id: 'lounge-switch', x: 1324, y: 860, targetLightIds: ['lounge-lamp'] },
  ],
  vip: {
    id: 'ambassador',
    x: 1580,
    y: 300,
    angle: Math.PI,
    escape: { x: 1660, y: 1000 },
    visionRange: 360,
    visionHalfAngle: 0.48,
  },
  guards: [
    patrol(350, [[320, 820], [320, 980], [200, 980], [200, 820]]),
    patrol(360, [[640, 240], [760, 240], [760, 400], [640, 400]]),
    patrol(365, [[700, 760], [820, 760], [820, 980], [640, 980]]),
    patrol(370, [[1100, 240], [1180, 240], [1180, 560], [1100, 560]]),
    patrol(375, [[1100, 860], [1180, 860], [1180, 1040], [1040, 1040]]),
    patrol(380, [[1660, 860], [1500, 860], [1500, 1040], [1680, 1040]]),
  ],
  cameras: [
    { x: 504, y: 540, minAngle: -0.5, maxAngle: 0.5, phase: 0.25 },
    { x: 964, y: 200, minAngle: 0.2, maxAngle: 1.4, phase: 0.5 },
    { x: 1256, y: 500, minAngle: 2.4, maxAngle: 3.9, phase: 0.35 },
    { x: 1788, y: 760, minAngle: 2.7, maxAngle: 4.1, phase: 0.15 },
  ],
  alarmPanels: [
    { x: 492, y: 360, wallSide: 'east' },
    { x: 952, y: 400, wallSide: 'east' },
    { x: 1792, y: 420, wallSide: 'west' },
  ],
  objectives: [
    { id: 'stop-vip', type: 'ELIMINATE', vipId: 'ambassador', x: 1580, y: 300, label: 'Stop the VIP' },
  ],
  extraction: { x: 176, y: 190, radius: 42 },
};
