// Player-facing effects; guard hearing is simulated independently in acoustics.js.
const SHOTS = {
  suppressed: { burst: [1700, 0.55, 0.09], thump: [175, 0.19, 0.07] },
  loud: { burst: [950, 0.92, 0.26], thump: [105, 0.43, 0.16] },
  dry: { burst: [2100, 0.28, 0.045] },
};

export function createGameAudio() {
  let context, noise, resume;

  function unlock() {
    const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AudioContext) return;
    context ??= new AudioContext();
    // Retry on a new gesture if the browser did not accept the previous one.
    if (context.state !== 'running') resume = context.resume().catch(() => {});
  }

  function whenReady(play) {
    if (context?.state === 'running') {
      play();
    } else if (resume) {
      const requested = performance.now();
      resume.then(() => {
        // A first shot may arrive while audio is starting. Don't replay stale sounds.
        if (context.state === 'running' && performance.now() - requested < 150) play();
      });
    }
  }

  function playTransient(source, lastNode, strength, duration) {
    const now = context.currentTime;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.001, now);
    envelope.gain.exponentialRampToValueAtTime(strength, now + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + duration);
    lastNode.connect(envelope);
    envelope.connect(context.destination);
    source.onended = () => {
      source.disconnect();
      if (lastNode !== source) lastNode.disconnect();
      envelope.disconnect();
    };
    source.start(now);
    source.stop(now + duration);
  }

  function tone(frequency, strength, duration) {
    const source = context.createOscillator();
    source.frequency.value = frequency;
    playTransient(source, source, strength, duration);
  }

  function burst(frequency, strength, duration) {
    if (!noise) {
      noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.26), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = 0.7;
    source.connect(filter);
    playTransient(source, filter, strength, duration);
  }

  return {
    unlock,
    clink() {
      whenReady(() => {
        tone(2370, 0.075, 0.13);
        tone(4150, 0.04, 0.07);
      });
    },
    thud() {
      whenReady(() => {
        burst(420, 0.12, 0.065);
        tone(115, 0.075, 0.08);
      });
    },
    shot(kind) {
      const effect = SHOTS[kind];
      if (!effect) return;
      whenReady(() => {
        burst(...effect.burst);
        if (effect.thump) tone(...effect.thump);
      });
    },
  };
}
