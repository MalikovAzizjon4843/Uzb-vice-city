import { ENGINE_LOOP_RPM } from './mix';

/** Every sound is computed here, so the game has no sound files and nobody else's recordings. */
type Samples = Float32Array<ArrayBuffer>;
type Random = () => number;

const TAU = Math.PI * 2;

/** Small repeatable generator (mulberry32): the same sounds in every game. */
export function createRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function noise(rate: number, seconds: number, random: Random): Samples {
  return Float32Array.from({ length: Math.round(rate * seconds) }, () => random() * 2 - 1);
}

/** Scales the loudest point to 0.9 and removes the constant part, which would click at start and stop. */
function normalize(out: Samples): Samples {
  const mean = out.reduce((sum, v) => sum + v, 0) / out.length;
  let peak = 1e-9;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs((out[i]! -= mean)));
  for (let i = 0; i < out.length; i++) out[i]! *= 0.9 / peak;
  return out;
}

/** Turns of the crankshaft pairs in the loop. More of them hide that it repeats. */
const ENGINE_CYCLES = 12;
const CYLINDERS = 4;

/**
 * Four-stroke, four-cylinder engine at ENGINE_LOOP_RPM. Every ignition rings the exhaust pipe for a moment.
 * The ring of one runs into the next and from the end back to the start, so the loop has no seam.
 */
export function engineLoop(rate: number, pulling: boolean, random: Random): Samples {
  const cycle = (rate * 120) / ENGINE_LOOP_RPM;
  const out = new Float32Array(Math.round(cycle * ENGINE_CYCLES));
  const interval = out.length / (ENGINE_CYCLES * CYLINDERS);
  // No two cylinders are equal, which gives the slow throb below the firing note.
  const strength = Array.from({ length: CYLINDERS }, () => 0.8 + 0.4 * random());
  const tones = pulling
    ? ([[95, 1, 0.011], [210, 0.75, 0.007], [470, 0.5, 0.004], [1150, 0.28, 0.002]] as const)
    : ([[85, 1, 0.013], [170, 0.55, 0.008], [390, 0.2, 0.004]] as const);
  const roughness = pulling ? 0.3 : 0.12;
  const length = Math.round(rate * 0.05);
  for (let n = 0; n < ENGINE_CYCLES * CYLINDERS; n++) {
    const start = Math.round(n * interval + (random() - 0.5) * rate * 0.0003);
    const level = strength[n % CYLINDERS]! * (0.92 + 0.16 * random());
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      let v = (random() * 2 - 1) * roughness * Math.exp(-t / 0.003);
      for (const [hz, gain, decay] of tones) v += gain * Math.sin(TAU * hz * t) * Math.exp(-t / decay);
      const at = (start + i + out.length) % out.length;
      out[at] = out[at]! + v * level;
    }
  }
  return normalize(out);
}

/** A few birds that sing now and then. */
export function birdsLoop(rate: number, random: Random): Samples {
  const seconds = 14;
  const out = new Float32Array(rate * seconds);
  for (let song = 0; song < 11; song++) {
    let at = random() * seconds;
    const base = 2300 + random() * 2200;
    const sweep = (random() - 0.35) * 1500;
    const duration = 0.05 + random() * 0.09;
    const level = 0.25 + random() * 0.75;
    for (let note = 2 + Math.floor(random() * 6); note > 0; note--) {
      const count = Math.round(duration * rate);
      const start = Math.round(at * rate);
      for (let i = 0; i < count; i++) {
        const u = i / count;
        const phase = TAU * (base * u + 0.5 * sweep * u * u) * duration;
        const i2 = (start + i) % out.length;
        out[i2] = out[i2]! + Math.sin(phase) * Math.sin(Math.PI * u) ** 2 * level;
      }
      at += duration * (1.4 + random() * 0.8);
    }
  }
  return normalize(out);
}

/** Two crickets, each with its own beat. Both beats fit the loop a whole number of times. */
export function cricketsLoop(rate: number): Samples {
  const seconds = 4;
  const out = new Float32Array(rate * seconds);
  for (const [hz, chirps, level] of [[4300, 7, 1], [4750, 9, 0.5]] as const) {
    for (let i = 0; i < out.length; i++) {
      const u = ((i / out.length) * chirps) % 1;
      if (u > 0.45) continue;
      const pulses = Math.sin(Math.PI * ((u / 0.45) * 4)) ** 2;
      out[i] = out[i]! + Math.sin((TAU * hz * i) / rate) * pulses * level;
    }
  }
  return normalize(out);
}

/** A crack that rolls away. Close lightning cracks, distant lightning only rumbles. */
export function thunder(rate: number, closeness: number, random: Random): Samples {
  const seconds = 5.5;
  const out = new Float32Array(Math.round(rate * seconds));
  // The echoes of one flash arrive one after another.
  const rolls = Array.from({ length: 7 }, (_, i) => ({
    at: i === 0 ? 0 : random() * 2.4,
    level: i === 0 ? 1 : 0.3 + random() * 0.5,
    decay: 0.35 + random() * 0.8,
  }));
  let low = 0;
  let lower = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const white = random() * 2 - 1;
    const cutoff = 70 + 260 * closeness * Math.exp(-t / 0.8);
    const k = 1 - Math.exp((-TAU * cutoff) / rate);
    low += (white - low) * k;
    lower += (low - lower) * k;
    let level = 0;
    for (const r of rolls) if (t > r.at) level += r.level * Math.min(1, (t - r.at) / 0.03) * Math.exp(-(t - r.at) / r.decay);
    out[i] = lower * 12 * level + white * 0.35 * closeness ** 3 * Math.exp(-t / 0.09);
  }
  fadeOut(out, rate * 0.8);
  return normalize(out);
}

/** Sheet metal and a dull thump. */
export function crash(rate: number, random: Random): Samples {
  const out = new Float32Array(Math.round(rate * 0.9));
  const plates = Array.from({ length: 6 }, () => ({ hz: 240 + random() * 1700, decay: 0.05 + random() * 0.14 }));
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    low += (random() * 2 - 1 - low) * 0.28;
    let v = Math.sin(TAU * (48 * t + 2.2 * (1 - Math.exp(-t / 0.05)))) * Math.exp(-t / 0.11) * 1.2;
    v += low * 1.5 * Math.exp(-t / 0.1);
    for (const p of plates) v += 0.13 * Math.sin(TAU * p.hz * t) * Math.exp(-t / p.decay);
    out[i] = v;
  }
  fadeOut(out, rate * 0.2);
  return normalize(out);
}

/** A tyre that hits a kerb stone: a dull knock and the rattle of the springs after it. */
export function thump(rate: number, random: Random): Samples {
  const out = new Float32Array(Math.round(rate * 0.28));
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    low += (random() * 2 - 1 - low) * 0.14;
    const knock = Math.sin(TAU * (62 * t + 1.1 * (1 - Math.exp(-t / 0.018)))) * Math.exp(-t / 0.05);
    const springs = Math.sin(TAU * 148 * t) * Math.exp(-t / 0.03) * 0.3 + (t > 0.07 ? Math.sin(TAU * 95 * t) * Math.exp(-(t - 0.07) / 0.035) * 0.28 : 0);
    out[i] = (knock + springs + low * 1.4 * Math.exp(-t / 0.03)) * Math.min(1, t / 0.002);
  }
  fadeOut(out, rate * 0.08);
  return normalize(out);
}

/** Two reeds a third apart, like most car horns. */
export function horn(rate: number): Samples {
  const out = new Float32Array(Math.round(rate * 0.55));
  for (const hz of [415, 523]) {
    for (let k = 1; k <= 7; k++) {
      const level = (k === 2 || k === 3 ? 1.2 : 1) / k;
      for (let i = 0; i < out.length; i++) out[i] = out[i]! + level * Math.sin((TAU * hz * k * i) / rate);
    }
  }
  for (let i = 0; i < out.length; i++) out[i]! *= Math.min(1, i / (rate * 0.015));
  fadeOut(out, rate * 0.05);
  return normalize(out);
}

/** A short frightened "aah": a voice that jumps up and falls, shaped by the two resonances of an open mouth. */
export function scream(rate: number, random: Random): Samples {
  const out = new Float32Array(Math.round(rate * 0.75));
  let phase = 0;
  let breath = 0;
  for (let i = 0; i < out.length; i++) {
    const u = i / out.length;
    const pitch = 430 + 380 * Math.sin(Math.PI * Math.min(1, u * 1.25) ** 0.7) + 14 * Math.sin(TAU * 7 * u);
    phase += (TAU * pitch) / rate;
    let v = 0;
    for (let k = 1; k * pitch < Math.min(5000, rate / 2); k++) {
      const hz = k * pitch;
      v += Math.sin(phase * k) * (Math.exp(-(((hz - 1050) / 420) ** 2)) + 0.5 * Math.exp(-(((hz - 2900) / 600) ** 2)) + 0.05);
    }
    breath += (random() * 2 - 1 - breath) * 0.5;
    out[i] = (v + breath * 0.25) * Math.min(1, u / 0.06) * (1 - u) ** 0.8;
  }
  return normalize(out);
}

function fadeOut(out: Samples, count: number): void {
  const n = Math.min(out.length, Math.round(count));
  for (let i = 0; i < n; i++) out[out.length - 1 - i]! *= i / n;
}
