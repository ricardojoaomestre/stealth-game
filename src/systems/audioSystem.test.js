import { describe, expect, it, vi } from 'vitest';
import { createGameAudio } from './audioSystem.js';

function fakeBrowser({ prefixed = false, storage } = {}) {
  const contexts = [];
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  class AudioContext extends EventTarget {
    constructor() {
      super();
      contexts.push(this);
    }

    nodes = [];
    destination = {};
    currentTime = 3;
    sampleRate = 48000;
    state = 'suspended';
    resume = vi.fn(async () => { this.state = 'running'; });
    createBuffer = vi.fn((channels, length) => ({ getChannelData: () => new Float32Array(length) }));

    node(kind, properties) {
      const node = { kind, connect: vi.fn(), disconnect: vi.fn(), ...properties };
      this.nodes.push(node);
      return node;
    }

    source(kind, properties) {
      return this.node(kind, { start: vi.fn(), stop: vi.fn(), ...properties });
    }

    createGain() { return this.node('gain', { gain: param() }); }
    createBiquadFilter() { return this.node('filter', { frequency: param(), Q: param() }); }
    createOscillator() { return this.source('oscillator', { frequency: param() }); }
    createBufferSource() { return this.source('noise'); }
  }
  const browser = Object.assign(new EventTarget(), {
    [prefixed ? 'webkitAudioContext' : 'AudioContext']: AudioContext,
    localStorage: storage,
  });
  const gesture = (type = 'pointerdown') => browser.dispatchEvent(new Event(type));
  return { audio: createGameAudio({ browser }), contexts, gesture };
}

describe('procedural game audio', () => {
  it.each(['pointerdown', 'touchstart', 'keydown'])('lazily unlocks on %s and creates one master gain', type => {
    const { audio, contexts, gesture } = fakeBrowser({ prefixed: type === 'touchstart' });
    audio.playDryFire();
    expect(contexts).toHaveLength(0);
    gesture(type);
    gesture();
    expect(contexts).toHaveLength(1);
    const [ctx] = contexts;
    expect(ctx.resume).toHaveBeenCalledOnce();
    expect(ctx.nodes[0].gain.value).toBe(0.45);
    expect(ctx.nodes[0].connect).toHaveBeenCalledExactlyOnceWith(ctx.destination);
  });

  it('retries on touch release and discards queued sounds when the level resets', async () => {
    const { audio, contexts, gesture } = fakeBrowser();
    gesture('touchstart');
    const [ctx] = contexts;
    ctx.state = 'suspended';
    ctx.resume.mockRejectedValueOnce(new Error('Gesture not accepted'));
    gesture('touchstart');
    audio.playCoinToss();
    audio.reset();
    audio.playDryFire();
    gesture('touchend');
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    expect(ctx.nodes.filter(node => node.start)).toHaveLength(1);
    expect(ctx.nodes.find(node => node.kind === 'oscillator').frequency.setValueAtTime)
      .toHaveBeenCalledExactlyOnceWith(2400, 3);
  });

  it('can play with blocked storage and is a no-op without Web Audio', () => {
    const { audio, contexts, gesture } = fakeBrowser({
      storage: { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Blocked'); } },
    });
    audio.setMuted(true);
    gesture();
    expect(audio.muted).toBe(true);
    expect(contexts[0].nodes[0].gain.value).toBe(0);
    const unsupported = createGameAudio({ browser: new EventTarget() });
    expect(() => unsupported.playAlarmSiren()).not.toThrow();
  });

  it('persists mute, stops scheduled voices, and keeps the alarm state across mute', () => {
    const values = new Map();
    const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
    const { audio, contexts, gesture } = fakeBrowser({ storage });
    gesture();
    const [ctx] = contexts;
    const [master] = ctx.nodes;
    audio.playReload();
    expect(ctx.nodes.filter(node => node.start).map(node => node.start.mock.calls[0][0])).toEqual([3, 3.24]);
    audio.playAlarmSiren();
    audio.setMuted(true);
    expect(master.gain.value).toBe(0);
    for (const node of ctx.nodes.slice(1)) expect(node.disconnect).toHaveBeenCalledOnce();
    const mutedCount = ctx.nodes.length;
    audio.playGunshot(false);
    expect(ctx.nodes).toHaveLength(mutedCount);
    const next = fakeBrowser({ storage });
    next.gesture();
    expect(next.audio.muted).toBe(true);
    expect(next.contexts[0].nodes[0].gain.value).toBe(0);
    audio.setMuted(false);
    expect(master.gain.value).toBe(0.45);
    expect(ctx.nodes).toHaveLength(mutedCount + 5);
  });

  it('routes finite voices through the master, reuses noise, and disconnects each voice graph', () => {
    const { audio, contexts, gesture } = fakeBrowser();
    gesture();
    const [ctx] = contexts;
    const [master] = ctx.nodes;
    audio.playFootstep(false);
    expect(ctx.nodes).toHaveLength(1);
    audio.playGunshot(true);
    audio.playGunshot(false);
    audio.playCoinToss();
    audio.playCoinLand();
    expect(ctx.createBuffer).toHaveBeenCalledOnce();
    const oscillators = ctx.nodes.filter(node => node.kind === 'oscillator');
    const bursts = ctx.nodes.filter(node => node.kind === 'noise');
    expect(oscillators.map(node => node.frequency.setValueAtTime.mock.calls[0][0]))
      .toEqual([380, 160, 2650, 4180]);
    expect(oscillators[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(75, 3.065);
    expect(oscillators[1].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(35, 3.14);
    expect(bursts.map(node => node.stop.mock.calls[0][0])).toEqual([3.045, 3.22, 3.05]);
    for (const node of ctx.nodes.filter(node => node.kind === 'gain' && node !== master)) {
      expect(node.connect).toHaveBeenCalledExactlyOnceWith(master);
    }
    for (const node of [...oscillators, ...bursts]) node.onended();
    for (const node of ctx.nodes.slice(1)) expect(node.disconnect).toHaveBeenCalledOnce();
    audio.reset();
    expect(master.disconnect).not.toHaveBeenCalled();
    for (const node of ctx.nodes.slice(1)) expect(node.disconnect).toHaveBeenCalledOnce();
  });

  it('maintains a single modulated siren and stops both sources when the alarm ends or resets', () => {
    const { audio, contexts, gesture } = fakeBrowser();
    audio.playAlarmSiren(); // Alarm can be marked active before audio is unlocked.
    gesture();
    const [ctx] = contexts;
    audio.playAlarmSiren();
    audio.playAlarmSiren(true);
    expect(ctx.nodes).toHaveLength(6);
    const [master, carrier, lfo, sweep, pulse, level] = ctx.nodes;
    expect(carrier.frequency.value).toBe(500);
    expect(lfo.frequency.value).toBeLessThan(1);
    expect(sweep.gain.value).toBe(60);
    expect(sweep.connect).toHaveBeenCalledExactlyOnceWith(carrier.frequency);
    expect(pulse.connect).toHaveBeenCalledExactlyOnceWith(level.gain);
    expect(level.connect).toHaveBeenCalledExactlyOnceWith(master);
    audio.playAlarmSiren(false);
    expect(carrier.stop).toHaveBeenCalledOnce();
    expect(lfo.stop).toHaveBeenCalledOnce();
    for (const node of ctx.nodes.slice(1)) expect(node.disconnect).toHaveBeenCalledOnce();
    audio.playAlarmSiren();
    audio.reset();
    gesture();
    expect(ctx.nodes).toHaveLength(11);
    for (const node of ctx.nodes.slice(1)) expect(node.disconnect).toHaveBeenCalledOnce();
  });
});
