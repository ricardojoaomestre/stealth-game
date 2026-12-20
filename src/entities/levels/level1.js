export default {
  id: 'perimeter-breach',
  codeName: '01 // PERIMETER BREACH',
  briefing: 'Slip past the courtyard patrols, recover the intel briefcase, and return to extraction.',
  parTime: 45,
  bounds: { x: 100, y: 100, w: 700, h: 510 },
  playerSpawn: { x: 158, y: 310, angle: 0 },
  startingAmmo: { mag: 6, reserve: 12, coins: 3 },
  walls: [
    { x: 76, y: 76, w: 748, h: 24 },
    { x: 76, y: 610, w: 748, h: 24 },
    { x: 76, y: 100, w: 24, h: 510 },
    { x: 800, y: 100, w: 24, h: 510 },
    // Two crossings: a covered courtyard gate and a longer service route.
    { x: 405, y: 100, w: 24, h: 170 },
    { x: 405, y: 368, w: 24, h: 121 },
    { x: 405, y: 580, w: 24, h: 30 },
    { x: 255, y: 230, w: 38, h: 120 },
    { x: 510, y: 245, w: 48, h: 138 },
    { x: 590, y: 465, w: 122, h: 30 },
  ],
  doors: [{ id: 'courtyard-gate', x: 405, y: 270, w: 24, h: 98, hinge: 'top' }],
  // The concrete block shades the west approach; the service crossing stays dark.
  lights: [
    { id: 'west-lane', x: 322, y: 407, radius: 150, isOn: true, shootable: true, switchId: 'west-switch' },
    { id: 'east-lane', x: 661, y: 377, radius: 160, isOn: true, shootable: true, switchId: 'east-switch' },
    { id: 'briefing-lamp', x: 722, y: 173, radius: 135, isOn: true, shootable: true, switchId: 'briefing-switch' },
  ],
  lightSwitches: [
    { id: 'west-switch', x: 273, y: 357, targetLightIds: ['west-lane'] },
    { id: 'east-switch', x: 565, y: 365, targetLightIds: ['east-lane'] },
    { id: 'briefing-switch', x: 738, y: 108, targetLightIds: ['briefing-lamp'] },
  ],
  guards: [
    {
      x: 365, y: 410, visionRange: 340, visionHalfAngle: 0.43,
      waypoints: [
        { x: 365, y: 410, wait: 0.8 }, { x: 365, y: 545, wait: 1.1 },
        { x: 220, y: 545, wait: 0.7 }, { x: 220, y: 410, wait: 0.8 },
      ],
    },
    {
      x: 735, y: 416, visionRange: 345, visionHalfAngle: 0.44,
      waypoints: [
        { x: 735, y: 416, wait: 0.8 }, { x: 610, y: 416, wait: 0.9 },
        { x: 610, y: 203, wait: 0.7 }, { x: 735, y: 203, wait: 1.25 },
      ],
    },
  ],
  cameras: [],
  alarmPanels: [{ x: 434, y: 393, wallSide: 'east' }],
  objectives: [{ id: 'briefcase', type: 'INTEL', x: 740, y: 145, label: 'Intel Briefcase', holdTime: 1.5 }],
  extraction: { x: 164, y: 168, radius: 42 },
};
