const gates = [
  { id: 'movement-gate', x: 390, stayOpen: true },
  { id: 'door_1', x: 650, locked: false, quietOnly: true },
  { id: 'door_3', x: 1090 },
  { id: 'door_4', x: 1480 },
  { id: 'door_5', x: 1830, keyColor: 'YELLOW' },
  { id: 'door_6', x: 2290 },
];
const coinPost = { x: 2230, y: 360 };

export default {
  id: 'field-training',
  codeName: '00 // FIELD TRAINING (TUTORIAL)',
  briefing: 'Clear six rooms in order, then extract.',
  parTime: 105,
  bounds: { x: 100, y: 100, w: 2400, h: 440 },
  playerSpawn: { x: 156, y: 360, angle: 0 },
  startingAmmo: { mag: 0, reserve: 0, coins: 0 },
  walls: [
    { x: 76, y: 76, w: 2448, h: 24 },
    { x: 76, y: 540, w: 2448, h: 24 },
    { x: 76, y: 100, w: 24, h: 440 },
    { x: 2500, y: 100, w: 24, h: 440 },
    ...gates.flatMap(({ x }) => [
      { x, y: 100, w: 22, h: 210 }, { x, y: 410, w: 22, h: 130 },
    ]),
    // L-shaped cover hides both devices at the marked lip until the player leans.
    { x: 785, y: 100, w: 30, h: 269 },
    { x: 815, y: 341, w: 55, h: 28 },
    { x: 929, y: 417, w: 75, h: 123 },
    { x: 1038, y: 391, w: 52, h: 20 },
    // Coin alcove off the main lane; it has no exit into another room.
    { x: 2048, y: 100, w: 20, h: 175 },
    { x: 2220, y: 100, w: 20, h: 160 },
  ],
  doors: gates.map(gate => ({
    y: 310, w: 22, h: 100, hinge: 'top', locked: true, manualOnly: true, ...gate,
  })),
  // The switch by spawn is optional; the guarded exercises retain their lit lanes.
  lights: [
    { id: 'practice-lamp', x: 216, y: 324, radius: 105, isOn: true, shootable: true, switchId: 'practice-switch' },
    { id: 'takedown-lamp', x: 1740, y: 360, radius: 106, isOn: true, shootable: false, switchId: null },
    { id: 'coin-lane-lamp', x: 2110, y: 360, radius: 172, isOn: true, shootable: false, switchId: null },
  ],
  lightSwitches: [{ id: 'practice-switch', x: 108, y: 310, targetLightIds: ['practice-lamp'] }],
  guards: [
    { id: 'key-guard', x: 1765, y: 360, angle: 0, sweepArc: 0, shootable: false, carriesKey: 'YELLOW' },
    { id: 'coin-guard', ...coinPost, angle: Math.PI, sweepArc: 0, visionRange: 235, coinLookDelay: 8,
      shootable: false, takedownAllowed: false },
  ],
  cameras: [{ id: 'cam_tut', x: 1059, y: 375, minAngle: 2.67, maxAngle: 4.65, phase: 0.5, shootable: false }],
  alarmPanels: [{ id: 'cam-panel', x: 975, y: 415, wallSide: 'north',
    linkedCameraId: 'cam_tut', interactionLocked: true }],
  targets: [232, 296, 360, 424, 488].map((y, i) => ({
    id: `bullseye_${i + 1}`, x: 1395, y, radius: 16, destroyed: false, requiresSuppressor: true,
  })),
  objectives: [],
  extraction: { x: 2420, y: 360, radius: 40 },
  tutorial: {
    walk: { x: 228, y: 360 },
    run: { x: 314, y: 360 },
    peek: { x: 765, y: 350 },
    range: { x: 1160, y: 360, mag: 3, reserve: 6 },
    throwLine: { x: 1966, y: 362 },
    bait: { x: 2156, y: 252, radius: 38 },
    coinPost,
    coins: 2,
  },
};
