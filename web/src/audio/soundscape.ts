import type { SoundMix } from './mix';
import { birdsLoop, crash, createRandom, cricketsLoop, engineLoop, horn, noise, scream, thump, thunder } from './samples';

/** Seconds in which a sound follows the game. Short enough for the engine, long enough not to crackle. */
const FOLLOW = 0.04;
const AMBIENCE_FOLLOW = 0.5;
/** Samples have their own rate: the browser converts, and only rain needs more than 12 kHz of sound. */
const RATE = 24000;
const NOISE_RATE = 44100;
const SOUND_SPEED = 340;
const MASTER = 0.8;
/** Other engines that sound at the same time. */
export const PASSING_VOICES = 5;

export type Shout = 'horn' | 'crash' | 'scream';

/** One other car. A gain of 0 silences the voice. */
export interface PassingSound {
  gain: number;
  pan: number;
  /** Playback rate of the engine loop. */
  rate: number;
}

interface Loop {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

export type SampleBank = ReturnType<typeof createSampleBank>;

/** Takes a tenth of a second or more, so call it while the game loads and not at the player's first key. */
export function createSampleBank() {
  const random = createRandom(20260711);
  return {
    random,
    hiss: toBuffer(noise(NOISE_RATE, 3.1, random), NOISE_RATE),
    pulling: toBuffer(engineLoop(RATE, true, random)),
    coasting: toBuffer(engineLoop(RATE, false, random)),
    birds: toBuffer(birdsLoop(RATE, random)),
    crickets: toBuffer(cricketsLoop(RATE)),
    shouts: {
      crash: toBuffer(crash(RATE, random)),
      horn: toBuffer(horn(RATE)),
      scream: toBuffer(scream(RATE, random)),
    } satisfies Record<Shout, AudioBuffer>,
    thump: toBuffer(thump(RATE, random)),
    // Made in advance as well: one near, one far.
    thunder: [toBuffer(thunder(RATE, 0.85, random)), toBuffer(thunder(RATE, 0.15, random))] as const,
  };
}

function toBuffer(samples: Float32Array<ArrayBuffer>, sampleRate = RATE): AudioBuffer {
  const buffer = new AudioBuffer({ length: samples.length, sampleRate });
  buffer.copyToChannel(samples, 0);
  return buffer;
}

/** The Web Audio graph. It knows nothing about the game, only a SoundMix. Also works offline, for tests. */
export class Soundscape {
  readonly #ctx: BaseAudioContext;
  readonly #master: GainNode;
  readonly #limiter: DynamicsCompressorNode;
  readonly #bank: SampleBank;
  readonly #passing: (Loop & { readonly pan: StereoPannerNode })[] = [];
  readonly #loops: Loop[] = [];
  readonly #enginePull: Loop;
  readonly #engineCoast: Loop;
  readonly #engineFilter: BiquadFilterNode;
  readonly #tyres: Loop;
  readonly #tyresFilter: BiquadFilterNode;
  readonly #gravel: Loop;
  readonly #spray: Loop;
  readonly #squeal: Loop;
  readonly #squealFilters: readonly [BiquadFilterNode, BiquadFilterNode];
  readonly #wind: Loop;
  readonly #rain: Loop;
  readonly #patter: Loop;
  readonly #city: Loop;
  readonly #birds: Loop;
  readonly #crickets: Loop;

  constructor(ctx: BaseAudioContext, bank: SampleBank) {
    this.#ctx = ctx;
    this.#bank = bank;
    const { hiss, coasting } = bank;
    // Many sounds at once must not clip.
    this.#limiter = new DynamicsCompressorNode(ctx, { threshold: -14, knee: 10, ratio: 8, attack: 0.004, release: 0.2 });
    this.#master = new GainNode(ctx, { gain: 0 });
    this.#master.connect(this.#limiter).connect(ctx.destination);

    const filter = (type: BiquadFilterType, frequency: number, Q = 0.7): BiquadFilterNode =>
      new BiquadFilterNode(ctx, { type, frequency, Q });

    this.#engineFilter = filter('lowpass', 800);
    this.#enginePull = this.#loop(bank.pulling, this.#engineFilter);
    this.#engineCoast = this.#loop(coasting, this.#engineFilter);
    for (let i = 0; i < PASSING_VOICES; i++) {
      const pan = new StereoPannerNode(ctx);
      pan.connect(this.#master);
      this.#passing.push({ ...this.#loop(coasting, null, 1, pan), pan });
    }
    this.#tyresFilter = filter('lowpass', 400);
    this.#tyres = this.#loop(hiss, this.#tyresFilter);
    this.#gravel = this.#loop(hiss, filter('bandpass', 620, 0.6), 0.55);
    this.#spray = this.#loop(hiss, filter('highpass', 2400));
    // Rubber sings on two notes at once.
    const squeal = [filter('bandpass', 900, 14), filter('bandpass', 1390, 18)] as const;
    this.#squealFilters = squeal;
    this.#squeal = this.#loop(hiss, squeal[0]);
    this.#squeal.source.connect(squeal[1]).connect(this.#squeal.gain);
    this.#wind = this.#loop(hiss, filter('bandpass', 420, 0.5), 0.8);
    this.#rain = this.#loop(hiss, filter('highpass', 1500));
    this.#patter = this.#loop(hiss, filter('bandpass', 520, 0.8), 0.7);
    this.#city = this.#loop(hiss, filter('lowpass', 150), 0.6);
    this.#birds = this.#loop(bank.birds, null);
    this.#crickets = this.#loop(bank.crickets, null);
  }

  setVolume(volume: number): void {
    this.#master.gain.setTargetAtTime(volume * MASTER, this.#ctx.currentTime, 0.08);
  }

  apply(mix: SoundMix): void {
    this.#follow(this.#enginePull.source.playbackRate, mix.engineRate);
    this.#follow(this.#engineCoast.source.playbackRate, mix.engineRate);
    this.#follow(this.#engineFilter.frequency, mix.engineCutoff);
    this.#follow(this.#enginePull.gain.gain, mix.enginePull);
    this.#follow(this.#engineCoast.gain.gain, mix.engineCoast);
    this.#follow(this.#tyres.gain.gain, mix.tyres);
    this.#follow(this.#tyresFilter.frequency, mix.tyresCutoff);
    this.#follow(this.#gravel.gain.gain, mix.gravel);
    this.#follow(this.#spray.gain.gain, mix.spray);
    // A narrow band holds only a small part of the noise.
    this.#follow(this.#squeal.gain.gain, mix.squeal * 5);
    this.#follow(this.#squealFilters[0].frequency, mix.squealPitch);
    this.#follow(this.#squealFilters[1].frequency, mix.squealPitch * 1.54);
    this.#follow(this.#wind.gain.gain, mix.wind);
    this.#follow(this.#rain.gain.gain, mix.rain * 0.5, AMBIENCE_FOLLOW);
    this.#follow(this.#patter.gain.gain, mix.rain * 0.7, AMBIENCE_FOLLOW);
    this.#follow(this.#city.gain.gain, mix.city * 3, AMBIENCE_FOLLOW);
    this.#follow(this.#birds.gain.gain, mix.birds, AMBIENCE_FOLLOW);
    this.#follow(this.#crickets.gain.gain, mix.crickets, AMBIENCE_FOLLOW);
  }

  /** Strength 0..1. */
  crash(strength: number): void {
    // A light touch is duller and higher than a wreck.
    this.#once(this.#bank.shouts.crash, 0.95 * strength, 1.5 - 0.6 * strength);
  }

  /** A wheel on a kerb, strength 0..1. */
  bump(strength: number): void {
    this.#once(this.#bank.thump, 0.2 + 0.4 * strength, 1.12 - 0.2 * strength + 0.08 * this.#bank.random());
  }

  /** `sounds` has one entry for every one of PASSING_VOICES. */
  passing(sounds: readonly PassingSound[]): void {
    this.#passing.forEach((voice, i) => {
      const { gain, pan, rate } = sounds[i]!;
      this.#follow(voice.gain.gain, gain * 0.42);
      this.#follow(voice.pan.pan, pan);
      this.#follow(voice.source.playbackRate, rate);
    });
  }

  /** Something short that happens around the player. */
  shout(kind: Shout, gain: number, pan: number): void {
    // People and horns are not all alike.
    if (gain > 0.004) this.#once(this.#bank.shouts[kind], gain * 0.6, 0.88 + 0.24 * this.#bank.random(), 0, pan);
  }

  /** The sound arrives after the flash, later from farther away. */
  thunder(distance: number): void {
    const closeness = Math.max(0, 1 - distance / 2800);
    const [near, far] = this.#bank.thunder;
    this.#once(closeness > 0.5 ? near : far, 0.25 + 0.65 * closeness, 0.85 + 0.3 * this.#bank.random(), distance / SOUND_SPEED);
  }

  dispose(): void {
    for (const { source } of this.#loops) source.stop();
    this.#master.disconnect();
    this.#limiter.disconnect();
  }

  #once(buffer: AudioBuffer, level: number, rate: number, delay = 0, pan = 0): void {
    const source = new AudioBufferSourceNode(this.#ctx, { buffer, playbackRate: rate });
    const gain = new GainNode(this.#ctx, { gain: level });
    source.connect(gain).connect(new StereoPannerNode(this.#ctx, { pan })).connect(this.#master);
    source.onended = () => gain.disconnect();
    source.start(this.#ctx.currentTime + delay);
  }

  #loop(buffer: AudioBuffer, filter: BiquadFilterNode | null, playbackRate = 1, output: AudioNode = this.#master): Loop {
    const source = new AudioBufferSourceNode(this.#ctx, { buffer, loop: true, playbackRate });
    const gain = new GainNode(this.#ctx, { gain: 0 });
    // The two engine loops share one filter after their gains, the others have their own before it.
    if (filter && filter === this.#engineFilter) {
      source.connect(gain).connect(filter);
      filter.connect(this.#master);
    } else {
      (filter ? source.connect(filter) : source).connect(gain).connect(output);
    }
    // Different starting points keep loops of the same noise from adding up to one sound.
    source.start(0, this.#bank.random() * buffer.duration);
    const loop = { source, gain };
    this.#loops.push(loop);
    return loop;
  }

  #follow(param: AudioParam, value: number, time = FOLLOW): void {
    param.setTargetAtTime(value, this.#ctx.currentTime, time);
  }
}
