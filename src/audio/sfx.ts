/** Synthesised spooky sounds. No audio files, so there is nothing to license. */

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(m: boolean): void { muted = m; }
export function isMuted(): boolean { return muted; }

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function noise(c: AudioContext, seconds: number): AudioBufferSourceNode {
  const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * seconds)), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

function tone(c: AudioContext, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, at = 0): OscillatorNode {
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

const sounds: Record<string, (c: AudioContext) => void> = {
  bell: (c) => {
    [1, 2.4, 3.9].forEach((m, i) => tone(c, 'sine', 440 * m, 440 * m * 0.995, 2.2 / (i + 1), 0.25 / (i + 1)));
  },
  chime: (c) => {
    [880, 1318, 1760].forEach((f, i) => tone(c, 'triangle', f, f, 0.9, 0.15, i * 0.12));
  },
  creak: (c) => {
    const o = tone(c, 'sawtooth', 90, 160, 1.4, 0.12);
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 23;
    lg.gain.value = 40;
    lfo.connect(lg).connect(o.frequency);
    lfo.start();
    lfo.stop(c.currentTime + 1.5);
  },
  thunder: (c) => {
    const n = noise(c, 2.5);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, c.currentTime);
    f.frequency.exponentialRampToValueAtTime(60, c.currentTime + 2.4);
    const g = c.createGain();
    g.gain.setValueAtTime(0.7, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 2.5);
    n.connect(f).connect(g).connect(c.destination);
    n.start();
  },
  ghost: (c) => {
    const o = tone(c, 'sine', 600, 220, 1.8, 0.2);
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 6;
    lg.gain.value = 30;
    lfo.connect(lg).connect(o.frequency);
    lfo.start();
    lfo.stop(c.currentTime + 1.9);
  },
  whisper: (c) => {
    const n = noise(c, 1.6);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3200;
    f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.linearRampToValueAtTime(0.25, c.currentTime + 0.5);
    g.gain.linearRampToValueAtTime(0.0001, c.currentTime + 1.6);
    n.connect(f).connect(g).connect(c.destination);
    n.start();
  },
  boo: (c) => {
    tone(c, 'sawtooth', 160, 70, 0.9, 0.3);
    tone(c, 'square', 80, 40, 0.9, 0.2);
    const n = noise(c, 0.3);
    const g = c.createGain();
    g.gain.setValueAtTime(0.4, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.3);
    n.connect(g).connect(c.destination);
    n.start();
  },
};

export function playSound(name: string): boolean {
  const fn = sounds[name.toLowerCase()];
  if (!fn) return false;
  const c = ac();
  if (c) fn(c);
  return true;
}

export function beep(): void {
  const c = ac();
  if (c) tone(c, 'square', 880, 880, 0.12, 0.1);
}

export const soundNames = Object.keys(sounds);
