// Player-facing sound only. Guard hearing and ripples are simulated in acoustics.js.
const SFX_KEY = 'stealth.sfxMuted';
const VOLUME = 0.45;
const FLOOR = 0.0001;
const STARTUP_WINDOW_MS = 250;

export function createGameAudio({ browser = globalThis, storage } = {}) {
  let muted = false;
  try {
    storage ??= browser.localStorage;
    muted = storage?.getItem(SFX_KEY) === 'true';
  } catch {
    // Audio still works in this session if storage is blocked.
  }

  let ctx, masterGain, whiteNoise, stopSiren;
  let alarmActive = false;
  const voices = new Set();
  const pending = [];

  // The carrier owns cleanup for the whole graph, including any modulation sources.
  function startVoice(sources, nodes, at, duration) {
    const carrier = sources[0];
    function cleanup() {
      voices.delete(cancel);
      carrier.onended = null;
      for (const node of [...sources, ...nodes]) node.disconnect();
    }
    function cancel() {
      for (const source of sources) source.stop();
      cleanup();
    }
    voices.add(cancel);
    carrier.onended = cleanup;
    for (const source of sources) {
      source.start(at);
      if (duration !== undefined) source.stop(at + duration);
    }
    return cancel;
  }

  function filter(type, from, to, at, duration) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.Q.value = 0.7;
    node.frequency.setValueAtTime(from, at);
    if (to !== from) node.frequency.exponentialRampToValueAtTime(to, at + duration);
    return node;
  }

  function transient(source, at, duration, volume, color) {
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(FLOOR, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + 0.002);
    envelope.gain.exponentialRampToValueAtTime(FLOOR, at + duration);
    envelope.connect(masterGain);
    if (color) {
      source.connect(color);
      color.connect(envelope);
    } else {
      source.connect(envelope);
    }
    startVoice([source], color ? [color, envelope] : [envelope], at, duration);
  }

  function tone(at, from, to, duration, volume, type = 'sine', cutoff) {
    const source = ctx.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, at);
    if (from !== to) source.frequency.exponentialRampToValueAtTime(to, at + duration);
    transient(source, at, duration, volume, cutoff && filter('lowpass', cutoff, cutoff, at, duration));
  }

  function noise(at, type, from, duration, volume, to = from) {
    if (!whiteNoise) {
      whiteNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.25), ctx.sampleRate);
      const samples = whiteNoise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = whiteNoise;
    transient(source, at, duration, volume, filter(type, from, to, at, duration));
  }

  function syncSiren() {
    if (!alarmActive || muted || ctx?.state !== 'running') {
      stopSiren?.();
      stopSiren = undefined;
      return;
    }
    if (stopSiren) return;
    const carrier = ctx.createOscillator();
    carrier.type = 'triangle';
    carrier.frequency.value = 500;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.85;
    const sweep = ctx.createGain();
    sweep.gain.value = 60;
    const pulse = ctx.createGain();
    pulse.gain.value = 0.024;
    const level = ctx.createGain();
    level.gain.value = 0.026;
    lfo.connect(sweep);
    sweep.connect(carrier.frequency);
    lfo.connect(pulse);
    pulse.connect(level.gain);
    carrier.connect(level);
    level.connect(masterGain);
    stopSiren = startVoice([carrier, lfo], [sweep, pulse, level], ctx.currentTime);
  }

  function onAudioState() {
    syncSiren();
    if (ctx.state !== 'running' || muted) return;
    const deadline = performance.now() - STARTUP_WINDOW_MS;
    for (const { play, requested } of pending.splice(0)) {
      if (requested >= deadline) play(ctx.currentTime);
    }
  }

  function unlock() {
    if (!ctx) {
      const AudioContext = browser.AudioContext || browser.webkitAudioContext;
      if (!AudioContext) return;
      try {
        ctx = new AudioContext();
      } catch {
        return;
      }
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : VOLUME;
      masterGain.connect(ctx.destination);
      ctx.addEventListener('statechange', onAudioState);
    }
    if (ctx.state === 'running') onAudioState();
    else if (ctx.state !== 'closed') ctx.resume().then(onAudioState, () => {});
  }

  // Capture before the HUD or playfield handles the gesture. Touch release is a
  // fallback for browsers that only grant transient activation at the end of a tap.
  for (const type of ['pointerdown', 'touchstart', 'keydown', 'pointerup', 'touchend']) {
    browser.addEventListener?.(type, unlock, { capture: true, passive: true });
  }

  function playEffect(play) {
    if (!ctx || muted) return;
    if (ctx.state === 'running') play(ctx.currentTime);
    else if (ctx.state !== 'closed') {
      const requested = performance.now();
      // Bound the startup queue even if the browser never grants audio access.
      if (pending.length >= 16) pending.shift();
      pending.push({ play, requested });
    }
  }

  function clearEffects() {
    pending.length = 0;
    for (const cancel of voices) cancel();
    stopSiren = undefined;
  }

  function chime(at) {
    tone(at, 660, 660, 0.08, 0.14);
    tone(at + 0.08, 990, 990, 0.08, 0.12);
  }

  return {
    get muted() { return muted; },
    setMuted(value) {
      muted = Boolean(value);
      try { storage?.setItem(SFX_KEY, String(muted)); } catch { /* Session-only setting. */ }
      if (masterGain) masterGain.gain.value = muted ? 0 : VOLUME;
      if (muted) clearEffects();
      else syncSiren();
    },
    reset() {
      alarmActive = false;
      clearEffects();
    },
    playFootstep(isRunning) {
      if (!isRunning) return;
      playEffect(at => {
        const variation = () => 0.88 + Math.random() * 0.24;
        noise(at, 'lowpass', 120 * variation(), 0.085, 0.32 * variation());
      });
    },
    playGunshot(suppressed) {
      playEffect(at => {
        if (suppressed) {
          tone(at, 380, 75, 0.065, 0.32);
          noise(at, 'bandpass', 1400, 0.045, 0.48);
        } else {
          tone(at, 160, 35, 0.14, 0.68);
          noise(at, 'lowpass', 9500, 0.22, 0.78, 1500);
        }
      });
    },
    playDryFire() {
      playEffect(at => tone(at, 2400, 2400, 0.018, 0.18, 'triangle'));
    },
    playReload() {
      playEffect(at => {
        tone(at, 900, 900, 0.03, 0.16, 'triangle');
        tone(at + 0.24, 1500, 600, 0.045, 0.2, 'triangle');
      });
    },
    playCoinToss() {
      playEffect(at => noise(at, 'bandpass', 400, 0.05, 0.2));
    },
    playCoinLand() {
      playEffect(at => {
        tone(at, 2650, 2650, 0.26, 0.18);
        tone(at, 4180, 4180, 0.26, 0.08);
      });
    },
    playDoor(isOpen, isLoud) {
      playEffect(at => {
        if (isLoud) {
          tone(at, 140, 45, 0.13, 0.52);
          noise(at + (isOpen ? 0.018 : 0), 'bandpass', 820, 0.055, 0.32);
        } else {
          tone(at, 520, 280, 0.04, isOpen ? 0.12 : 0.16, 'triangle');
        }
      });
    },
    playKeyPickup() { playEffect(chime); },
    playPanelInteract() { playEffect(chime); },
    playLockedBuzz() {
      playEffect(at => {
        tone(at, 130, 130, 0.06, 0.15, 'sawtooth', 430);
        tone(at + 0.09, 130, 130, 0.06, 0.15, 'sawtooth', 430);
      });
    },
    playTakedown() {
      playEffect(at => {
        tone(at, 110, 40, 0.09, 0.44);
        noise(at, 'lowpass', 540, 0.07, 0.32);
      });
    },
    playTargetHit() {
      playEffect(at => tone(at, 1100, 1100, 0.09, 0.19, 'triangle'));
    },
    playGuardSuspicious() {
      playEffect(at => {
        tone(at, 330, 330, 0.07, 0.12);
        tone(at + 0.07, 390, 390, 0.07, 0.1);
      });
    },
    playGuardAlert() {
      playEffect(at => tone(at, 580, 440, 0.16, 0.22, 'sawtooth', 1000));
    },
    playAlarmSiren(active = true) {
      alarmActive = active;
      syncSiren();
    },
  };
}

export const SFX_FILES = {
  footstep: ['assets/sfx/footstep.mp3', 'assets/sfx/footstep.wav'],
  gunshot: ['assets/sfx/gunshot.mp3', 'assets/sfx/gunshot.wav'],
  gunshotLoud: ['assets/sfx/gunshot-loud.mp3', 'assets/sfx/gunshot-loud.wav'],
  dryFire: ['assets/sfx/dry-fire.mp3', 'assets/sfx/dry-fire.wav'],
  reload: ['assets/sfx/reload.mp3', 'assets/sfx/reload.wav'],
  coinToss: ['assets/sfx/coin-toss.mp3', 'assets/sfx/coin-toss.wav'],
  coinLand: ['assets/sfx/coin-land.mp3', 'assets/sfx/coin-land.wav'],
  door: ['assets/sfx/door.mp3', 'assets/sfx/door.wav'],
  keyPickup: ['assets/sfx/key-pickup.mp3', 'assets/sfx/key-pickup.wav'],
  panel: ['assets/sfx/panel.mp3', 'assets/sfx/panel.wav'],
  locked: ['assets/sfx/locked.mp3', 'assets/sfx/locked.wav'],
  takedown: ['assets/sfx/takedown.mp3', 'assets/sfx/takedown.wav'],
  targetHit: ['assets/sfx/target-hit.mp3', 'assets/sfx/target-hit.wav'],
  suspicious: ['assets/sfx/suspicious.mp3', 'assets/sfx/suspicious.wav'],
  alert: ['assets/sfx/alert.mp3', 'assets/sfx/alert.wav'],
  alarm: ['assets/sfx/alarm.mp3', 'assets/sfx/alarm.wav'],
};

function loadSample(Howl, sources) {
  return new Promise(resolve => {
    const sample = new Howl({
      src: sources,
      volume: VOLUME,
      preload: true,
      onload: () => resolve(sample),
      onloaderror: () => {
        sample.unload();
        resolve(null);
      },
    });
  });
}

async function attachHowler(engine, browser) {
  if (!browser?.document) return;
  let Howl, Howler;
  try {
    ({ Howl, Howler } = await import('howler'));
  } catch {
    return;
  }
  if (!Howl) return;
  const samples = {};
  await Promise.all(Object.entries(SFX_FILES).map(async ([name, sources]) => {
    samples[name] = await loadSample(Howl, sources);
  }));
  const playSample = (name, fallback) => (...args) => {
    if (engine.muted) return;
    const sample = samples[name];
    if (sample) sample.play();
    else fallback(...args);
  };
  const fallback = {
    playFootstep: engine.playFootstep.bind(engine),
    playGunshot: engine.playGunshot.bind(engine),
    playDryFire: engine.playDryFire.bind(engine),
    playReload: engine.playReload.bind(engine),
    playCoinToss: engine.playCoinToss.bind(engine),
    playCoinLand: engine.playCoinLand.bind(engine),
    playDoor: engine.playDoor.bind(engine),
    playKeyPickup: engine.playKeyPickup.bind(engine),
    playPanelInteract: engine.playPanelInteract.bind(engine),
    playLockedBuzz: engine.playLockedBuzz.bind(engine),
    playTakedown: engine.playTakedown.bind(engine),
    playTargetHit: engine.playTargetHit.bind(engine),
    playGuardSuspicious: engine.playGuardSuspicious.bind(engine),
    playGuardAlert: engine.playGuardAlert.bind(engine),
    playAlarmSiren: engine.playAlarmSiren.bind(engine),
    setMuted: engine.setMuted.bind(engine),
    reset: engine.reset.bind(engine),
  };
  engine.playFootstep = isRunning => { if (isRunning) playSample('footstep', fallback.playFootstep)(isRunning); };
  engine.playGunshot = suppressed => playSample(suppressed ? 'gunshot' : 'gunshotLoud', fallback.playGunshot)(suppressed);
  engine.playDryFire = playSample('dryFire', fallback.playDryFire);
  engine.playReload = playSample('reload', fallback.playReload);
  engine.playCoinToss = playSample('coinToss', fallback.playCoinToss);
  engine.playCoinLand = playSample('coinLand', fallback.playCoinLand);
  engine.playDoor = playSample('door', fallback.playDoor);
  engine.playKeyPickup = playSample('keyPickup', fallback.playKeyPickup);
  engine.playPanelInteract = playSample('panel', fallback.playPanelInteract);
  engine.playLockedBuzz = playSample('locked', fallback.playLockedBuzz);
  engine.playTakedown = playSample('takedown', fallback.playTakedown);
  engine.playTargetHit = playSample('targetHit', fallback.playTargetHit);
  engine.playGuardSuspicious = playSample('suspicious', fallback.playGuardSuspicious);
  engine.playGuardAlert = playSample('alert', fallback.playGuardAlert);
  engine.playAlarmSiren = (active = true) => {
    const sample = samples.alarm;
    if (!sample) {
      fallback.playAlarmSiren(active);
      return;
    }
    if (active && !engine.muted) {
      sample.loop(true);
      if (!sample.playing()) sample.play();
    } else sample.stop();
  };
  engine.setMuted = value => {
    fallback.setMuted(value);
    Howler?.mute?.(engine.muted);
    if (engine.muted) samples.alarm?.stop();
  };
  engine.reset = () => {
    samples.alarm?.stop();
    fallback.reset();
  };
}

export function createAudioManager(options = {}) {
  const engine = createGameAudio(options);
  attachHowler(engine, options.browser ?? globalThis);
  return engine;
}
