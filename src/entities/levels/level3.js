export default {
  id: 'command-vault',
  codeName: '03 // COMMAND VAULT',
  briefing: 'Hack the Security Terminal to open the vault, recover the Classified Drive, and get out.',
  parTime: 90,
  bounds: { x: 100, y: 100, w: 1160, h: 730 },
  playerSpawn: { x: 168, y: 326, angle: 0 },
  startingAmmo: { mag: 4, reserve: 2, coins: 3 },
  walls: [
    { x: 76, y: 76, w: 1208, h: 24 },
    { x: 76, y: 830, w: 1208, h: 24 },
    { x: 76, y: 100, w: 24, h: 730 },
    { x: 1260, y: 100, w: 24, h: 730 },
    { x: 470, y: 100, w: 24, h: 170 },
    { x: 470, y: 390, w: 24, h: 210 },
    { x: 470, y: 720, w: 24, h: 110 },
    { x: 100, y: 440, w: 180, h: 24 },
    { x: 380, y: 440, w: 90, h: 24 },
    { x: 494, y: 440, w: 206, h: 24 },
    { x: 810, y: 440, w: 90, h: 24 },
    // The vault has a single entrance, opened by the terminal.
    { x: 900, y: 100, w: 24, h: 435 },
    { x: 900, y: 535, w: 24, h: 115, opensAfter: 'security-terminal' },
    { x: 900, y: 650, w: 24, h: 180 },
    { x: 924, y: 379, w: 190, h: 24 },
    { x: 232, y: 221, w: 116, h: 32 },
    { x: 235, y: 570, w: 110, h: 34 },
    { x: 583, y: 180, w: 180, h: 35 },
    { x: 600, y: 535, w: 38, h: 123 },
    { x: 742, y: 695, w: 100, h: 38 },
    { x: 1004, y: 590, w: 33, h: 103 },
    { x: 1090, y: 507, w: 115, h: 32 },
    { x: 1005, y: 765, w: 165, h: 18 },
  ],
  doors: [
    { id: 'command-entry', x: 470, y: 270, w: 24, h: 120, hinge: 'top' },
    { id: 'command-quarters', x: 280, y: 440, w: 100, h: 24, hinge: 'left' },
    { id: 'command-aisle', x: 700, y: 440, w: 110, h: 24, hinge: 'left' },
  ],
  lights: [
    { id: 'quarters-lamp', x: 363, y: 347, radius: 140, isOn: true, shootable: true, switchId: 'quarters-switch' },
    { id: 'command-lamp', x: 657, y: 344, radius: 172, isOn: true, shootable: true, switchId: 'command-switch' },
    { id: 'terminal-lamp', x: 812, y: 198, radius: 112, isOn: true, shootable: true, switchId: 'command-switch' },
    { id: 'aisle-lamp', x: 770, y: 574, radius: 142, isOn: true, shootable: true, switchId: 'aisle-switch' },
    { id: 'vault-lamp', x: 1152, y: 653, radius: 145, isOn: true, shootable: true, switchId: 'vault-switch' },
  ],
  lightSwitches: [
    { id: 'quarters-switch', x: 353, y: 247, targetLightIds: ['quarters-lamp'] },
    { id: 'command-switch', x: 502, y: 406, targetLightIds: ['command-lamp', 'terminal-lamp'] },
    { id: 'aisle-switch', x: 646, y: 602, targetLightIds: ['aisle-lamp'] },
    { id: 'vault-switch', x: 1045, y: 619, targetLightIds: ['vault-lamp'] },
  ],
  guards: [
    {
      x: 350, y: 390, visionRange: 355, visionHalfAngle: 0.47,
      waypoints: [
        { x: 350, y: 390, wait: 0.65 }, { x: 350, y: 535, wait: 0.65 },
        { x: 415, y: 535, wait: 0.6 }, { x: 415, y: 655, wait: 0.8 },
        { x: 415, y: 535, wait: 0.55 }, { x: 340, y: 535, wait: 0.55 },
        { x: 340, y: 390, wait: 0.7 }, { x: 415, y: 330, wait: 0.9 },
      ],
    },
    {
      x: 544, y: 371, visionRange: 365, visionHalfAngle: 0.49,
      waypoints: [
        { x: 544, y: 371, wait: 0.55 }, { x: 802, y: 371, wait: 0.7 },
        { x: 802, y: 253, wait: 0.8 }, { x: 544, y: 253, wait: 0.65 },
      ],
    },
    {
      x: 850, y: 586, visionRange: 375, visionHalfAngle: 0.49,
      waypoints: [
        { x: 850, y: 586, wait: 0.9 }, { x: 752, y: 586, wait: 0.65 },
        { x: 752, y: 405, wait: 0.7 }, { x: 752, y: 668, wait: 0.6 },
        { x: 851, y: 668, wait: 0.65 },
      ],
    },
    {
      x: 1190, y: 562, visionRange: 380, visionHalfAngle: 0.51,
      waypoints: [
        { x: 1190, y: 562, wait: 0.6 }, { x: 1078, y: 562, wait: 0.75 },
        { x: 1078, y: 747, wait: 0.95 }, { x: 1190, y: 747, wait: 0.7 },
      ],
    },
  ],
  cameras: [
    { x: 888, y: 415, minAngle: 2.85, maxAngle: 4.5, phase: 0.17 },
    { x: 935, y: 420, minAngle: 0.13, maxAngle: 1.65, phase: 0.57 },
  ],
  alarmPanels: [
    { x: 499, y: 402, wallSide: 'east' },
    { x: 1255, y: 680, wallSide: 'west' },
  ],
  objectives: [
    { id: 'security-terminal', type: 'SABOTAGE', x: 828, y: 149, label: 'Security Terminal', holdTime: 2 },
    {
      id: 'classified-drive', type: 'INTEL', x: 1208, y: 696, label: 'Classified Drive',
      holdTime: 1.75, requires: ['security-terminal'],
    },
  ],
  extraction: { x: 160, y: 165, radius: 42 },
};
