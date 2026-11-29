/**
 * The room's sound, synthesised with Web Audio — no audio files.
 *
 *  - room tone: brown noise through a low-pass, plus a faint mains hum
 *  - the city: filtered noise from the window, louder at the window stop and
 *    busier by day
 *  - one-shots: hover ticks, clicks, the camera's whoosh, the light switch,
 *    the skateboard and the neon's buzz
 *
 * Muted by default. Nothing is created until the visitor turns sound on, and
 * the context only starts inside a user gesture, as browsers require.
 */

import { useAmbience, daylight } from './ambience';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let cityGain: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

const MASTER = 0.55;

function makeNoise(c: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = white;
  }
  return buf;
}

function loop(c: AudioContext, buf: AudioBuffer): AudioBufferSourceNode {
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.start();
  return src;
}

/** Builds the graph on first use. Must run inside a user gesture. */
function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  noiseBuf = makeNoise(ctx, 2, false);

  // Room tone.
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 220;
  const toneGain = ctx.createGain();
  toneGain.gain.value = 0.22;
  loop(ctx, makeNoise(ctx, 4, true)).connect(tone).connect(toneGain).connect(master);
  const hum = ctx.createOscillator();
  hum.frequency.value = 50;
  const humGain = ctx.createGain();
  humGain.gain.value = 0.008;
  hum.connect(humGain).connect(master);
  hum.start();

  // The city through the glass.
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 700;
  band.Q.value = 0.6;
  cityGain = ctx.createGain();
  cityGain.gain.value = 0.02;
  loop(ctx, makeNoise(ctx, 4, true)).connect(band).connect(cityGain).connect(master);
  return ctx;
}

/** Fade the whole mix in or out. Turning on must be called from a gesture. */
export function setSoundOn(on: boolean) {
  if (on) ensure();
  if (!ctx || !master) return;
  if (on && ctx.state === 'suspended') ctx.resume();
  master.gain.setTargetAtTime(on ? MASTER : 0, ctx.currentTime, 0.25);
}

/** Louder at the window stop; busier by day. */
export function setCityLevel(atWindow: boolean) {
  if (!ctx || !cityGain) return;
  const day = daylight(useAmbience.getState().hour);
  const level = (atWindow ? 0.11 : 0.025) * (0.7 + 0.6 * day);
  cityGain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
}

const live = () => ctx && master && !useAmbience.getState().muted && ctx.state === 'running';

function blip(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', slideTo?: number) {
  if (!live()) return;
  const c = ctx!;
  const t = c.currentTime;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function burst(dur: number, gain: number, filter: BiquadFilterType, from: number, to = from, q = 1) {
  if (!live() || !noiseBuf) return;
  const c = ctx!;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

export const sfx = {
  hover: () => blip(2400, 0.04, 0.035),
  click: () => {
    blip(880, 0.07, 0.07, 'triangle');
    window.setTimeout(() => blip(1320, 0.09, 0.05, 'triangle'), 45);
  },
  /** Camera move between stops. */
  whoosh: () => burst(0.9, 0.16, 'bandpass', 300, 1800, 0.8),
  /** The wall switch: a plastic clack with a low thump. */
  toggle: () => {
    burst(0.05, 0.4, 'highpass', 2500);
    blip(140, 0.09, 0.12, 'sine', 70);
  },
  /** Deck pop and landing. */
  pop: () => {
    burst(0.06, 0.5, 'bandpass', 1400, 900, 2);
    blip(220, 0.08, 0.15, 'triangle', 120);
  },
  land: () => {
    burst(0.12, 0.45, 'lowpass', 900, 300);
    blip(90, 0.14, 0.2, 'sine', 50);
  },
  bounce: () => blip(160, 0.12, 0.18, 'sine', 70),
  /** Rahul waving back: two rising notes. */
  hi: () => {
    blip(660, 0.12, 0.06, 'triangle');
    window.setTimeout(() => blip(990, 0.16, 0.05, 'triangle'), 110);
  },
  /** Neon tube buzz. */
  buzz: () => blip(120, 0.35, 0.05, 'sawtooth'),
};
