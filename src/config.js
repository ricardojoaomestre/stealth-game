const radians = degrees => degrees * Math.PI / 180;
const silentWalkCap = 88;

export const LOOP = { step: 1 / 120, maxFrame: 0.05 };

export const MOVEMENT = {
  radius: 16,
  accelTime: 0.10,
  decelTime: 0.075,
  silentWalkCap,
  defaultWalkSpeed: silentWalkCap,
  sprintScale: 1.4,
  maxRunSpeed: silentWalkCap * 1.4,
  aimWalkScale: 0.9,
};

export const AIM = {
  autoLockEnabled: true,
  stationarySpeed: 20,
  stationaryRate: 1.85,
  movingRate: 0.9,
  decay: 2.8,
  lockThreshold: 0.80,
  turnSpeed: 9.5,
  range: 380,
  assistArc: 0.28,
  lockAssistArc: 0.12,
  coneRange: 260,
  coneMin: 0.02,
  coneUnfocused: 0.34,
};

export const WEAPON = {
  magazine: 6,
  reserve: 12,
  bulletLife: 1.2,
  falloffStart: 320,
  lethalRange: 340,
  maxRange: 440,
  falloffSpread: 0.46,
  dryCooldown: 0.2,
  spread: 0.38,
  maxBloom: 0.35,
  bloomDecay: 0.65,
  suppressed: { speed: 920, sound: 95, kick: 70, cooldown: 0.32, bloom: 0.10, trauma: 0.18 },
  loud: { speed: 1180, sound: 520, kick: 185, cooldown: 0.25, bloom: 0.14, trauma: 0.28 },
};

export const JUICE = {
  hitstopDuration: 0.05,
  hitFlashDuration: 0.06,
  koStagger: 0.20,
  impactTrauma: 0.54,
  knockbackSpeed: 240,
  cqcKnockbackSpeed: 85,
  floorFriction: 8,
  slideStopSpeed: 5,
  recoilDistance: 5,
  recoilRecovery: 0.15,
  shotKick: 5.5,
  shotKickRecovery: 14,
  tracerLength: 30,
  stretch: 0.08,
  muzzle: {
    suppressed: { duration: 0.035, extension: 7, length: 14, width: 4, color: '#a5f3fc' },
    loud: { duration: 0.055, extension: 2, length: 24, width: 8, color: '#fbbf24' },
  },
  sparks: { duration: 0.14, count: 6, spread: 0.85, minSpeed: 55, maxSpeed: 160 },
  casing: {
    limit: 60, flightTime: 0.24, bounceTime: 0.10, speed: 72, friction: 7, bounce: 0.42,
  },
  dust: { duration: 0.24, spacing: 24, drift: 12 },
  ghost: { fadeDuration: 0.65, pulseRate: 6, ringRadius: 22 },
};

export const DISTRACTION = {
  coins: 3,
  maxDistance: 280,
  facingDistance: 220,
  flightTime: 0.45,
  radius: 3,
  restitution: 0.5,
};

export const CQC = {
  reach: 52,
  halfArc: radians(110 / 2),
  duration: 0.28,
  grabOffset: 20,
  trauma: 0.40,
};

export const LIGHTING = {
  switchReach: 44,
  switchSuspicion: 0.55,
  shadowRangeScale: 125 / 360,
  litSuspicionScale: 2,
  litVisionScale: 1.25,
  litVisionMaxBonus: 0.15,
  shadowSuspicionScale: 0.4,
  bulbHitRadius: 16,
  shatterRadius: 150,
  sparkDuration: 0.32,
};

export const BODY_DRAG = {
  reach: 42,
  speed: 68,
  turnScale: 0.72,
  offset: 24,
  radius: 11,
  followRate: 14,
  maxSeparation: 58,
  markDuration: 0.32,
};

export const WEAPON_CARRY = {
  dropReach: 36,
  lockTime: 0.4,
};

export const CHECKPOINT = {
  rearm: 0.6,
};

export const ESCORT = {
  radius: 14,
  reach: 44,
  followDistance: 34,
};

export const VIP = {
  radius: 16,
  hitRadius: 18,
  escapeReach: 28,
  fleeSpeed: 105,
};

export const GUARD = {
  radius: 16,
  hitRadius: 18,
  visionRange: 360,
  visionHalfArc: 0.48,
  closeDetectionTime: 0.55,
  edgeDetectionTime: 1.2,
  closeVisionRange: 40,
  suspiciousThreshold: 0.35,
  suspicionDecay: 0.12,
  sweepRate: 0.9,
  sweepArc: 0.65,
  patrolSpeed: 52,
  suspiciousSpeed: 40,
  pursuitSpeed: 86,
  alertReactTime: 0.48,
  cornerWaitMin: 2.5,
  cornerWaitMax: 3.5,
  paceDamping: 8,
  brakingDistance: 24,
  bodyVisionRange: 240,
  shadowBodyVisionRange: 75,
  bodySuspicion: 0.65,
  peripheralRange: 95,
  litPeripheralRange: 125,
  peripheralSuspicionRate: 1.6,
  alertProximityRange: 55,
  trackingTurn: 10,
  investigateDuration: 3.5,
  searchDuration: 4,
  retargetDistance: 6,
  pursuitStopDistance: 28,
  grazeStun: 1.6,
};

export const SECURITY = {
  alarmVisionScale: 1.2,
  alarmDuration: 30,
  camera: {
    range: 380,
    halfArc: radians(24),
    detectionTime: 0.8,
    suspicionDecay: 0.8,
    sweepSpeed: 0.28,
    sweepDwell: 1.6,
    sweeps: {
      north: [radians(-147), radians(-33)],
      west: [radians(123), radians(237)],
    },
    pulseRadius: 350,
    hitRadius: 9,
    shatterRadius: 160,
    sparkDuration: 0.42,
  },
  panel: {
    dispatchRange: 280,
    runSpeedScale: 1.45,
    activationTime: 1.5,
    sabotageRange: 44,
    sabotageTime: 1.2,
    standOff: 20,
  },
};

export const DOOR = {
  reach: 54, noiseRadius: 140, closeDelay: 2.5, keycardCloseDelay: 2.2, swingTime: 0.25, pickupRadius: 30,
  thickness: 12,
};

export const OBJECTIVE_DESK = { width: 32, depth: 20, reach: 44 };

export const SOUND = {
  scuffle: 45,
  dry: 55,
  reload: 65,
  impact: 70,
  coin: 180,
  shout: 220,
  stepMin: 40,
  stepMax: 250,
  stepInterval: 0.85,
  stepThreshold: silentWalkCap,
  stepReferenceSpeed: 120,
  rippleStart: 10,
  rippleEase: 8,
  rippleMinSpeed: 90,
  pulseWidth: 1.2,
  pulseDash: 11,
  pulseGap: 8,
  // [gain at the edge of earshot, gain at the source]
  suspicion: {
    step: [0.45, 0.65],
    coin: [0.45, 0.65],
    impact: [0.40, 0.58],
    dry: [0.35, 0.50],
    reload: [0.22, 0.38],
    scuffle: [0.35, 0.50],
    shout: [0.55, 0.85],
    suppressed: [0.48, 0.73],
    loud: [1, 1],
    shatter: [0.45, 0.65],
    glass: [0.45, 0.65],
    door: [0.45, 0.65],
  },
};

export const GUARD_FOOTSTEP = { range: 230, stride: 42, lifetime: 0.48 };

export const INPUT = {
  stickRadius: 76,
  aimStickRadius: 85,
  aimResponse: 1.35,
  minAimTurnScale: 0.35,
  deadzone: 0.12,
  moveDeadzone: 0.14,
  walkResponse: 1.2,
  sprintThreshold: 0.78,
  sprintHoldMs: 120,
  outerRingFire: false,
  outerTrigger: 0.90,
  triggerHysteresis: 0.15,
  quickTapMs: 220,
  quickTapTravel: 16,
  pointerIdleMs: 500,
};

export const CAMERA = {
  lead: 30, aimLead: 55, peekLead: 135,
  compactWidth: 950, compactZoom: 0.72,
  damping: 6, traumaDecay: 3.2, shakePixels: 20,
};

export const VISIBILITY = {
  clearRadius: 290,
  fogRadius: 430,
  peekCornerDistance: 42,
  peekOffset: 26,
};
