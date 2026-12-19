const gates = [
  ['training-walk', 400], ['training-peek', 760], ['training-yellow', 1200, 'YELLOW'],
  ['training-range', 1590], ['training-exit', 1920],
];

export default {
  id: 'field-training',
  codeName: '00 // FIELD TRAINING (TUTORIAL)',
  briefing: 'Clear six practical exercises, then extract.',
  parTime: 105,
  bounds: { x: 100, y: 100, w: 2000, h: 420 },
  playerSpawn: { x: 166, y: 402, angle: 0 },
  startingAmmo: { mag: 4, reserve: 0, coins: 3 },
  walls: [
    { x: 76, y: 76, w: 2048, h: 24 },
    { x: 76, y: 520, w: 2048, h: 24 },
    { x: 76, y: 100, w: 24, h: 420 },
    { x: 2100, y: 100, w: 24, h: 420 },
    ...gates.flatMap(([, x]) => [
      { x, y: 100, w: 22, h: 250 }, { x, y: 454, w: 22, h: 66 },
    ]),
    { x: 100, y: 260, w: 300, h: 24 },
    { x: 560, y: 100, w: 40, h: 194 },
    // The lean reveals the upper patrol; the lower lane stays screened on the way out.
    { x: 558, y: 337, w: 202, h: 24 },
    { x: 925, y: 100, w: 32, h: 173 },
    { x: 1395, y: 307, w: 45, h: 143 },
    { x: 1735, y: 205, w: 34, h: 105 },
  ],
  doors: gates.map(([id, x, keyColor = null]) => ({
    id, x, y: 350, w: 22, h: 104, hinge: 'top', locked: true, keyColor, manualOnly: true,
  })),
  guards: [
    { x: 275, y: 222, angle: Math.PI / 2, sweepArc: 0, trainingRole: 'noise-monitor' },
    {
      x: 676, y: 250, trainingRole: 'peek-guard',
      waypoints: [{ x: 676, y: 250 }, { x: 700, y: 250 }],
    },
    { x: 1035, y: 402, angle: 0, sweepArc: 0, coinLookDelay: 3, trainingRole: 'coin-guard', carriesKey: 'YELLOW' },
    { x: 1840, y: 402, angle: 0, sweepArc: 0, trainingRole: 'final-target' },
  ],
  cameras: [{ id: 'training-camera', x: 1545, y: 326, minAngle: 2.92, maxAngle: 3.9, phase: 0.4 }],
  alarmPanels: [{ id: 'training-panel', x: 1227, y: 314, wallSide: 'east', trainingOnly: true }],
  objectives: [],
  extraction: { x: 2020, y: 402, radius: 40 },
  tutorial: {
    start: { x: 166, y: 402 },
    quietFinish: { x: 357, y: 402 },
    peek: { x: 534, y: 310 },
    throwLine: { x: 861, y: 402 },
    bait: { x: 1081, y: 402 },
    coinPost: { x: 1035, y: 402 },
    panel: { x: 1254, y: 314 },
    cameraBypass: { x: 1560, y: 481 },
  },
};
