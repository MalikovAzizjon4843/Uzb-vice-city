import type { HemisphereLight as Hemisphere, IUniform, Scene, Texture } from 'three';
import { BackSide, ClampToEdgeWrapping, Color, DataTexture, DataUtils, HalfFloatType, HemisphereLight, LinearFilter, RGBAFormat, RepeatWrapping, ShaderMaterial, Vector2 } from 'three';
import type { Light } from 'three';
import type { Air } from '../contracts/world';
import { smoothstep } from './daylight';
import { SkyPhoto, lightOn } from './skyPhoto';
import { TO_LIGHT, toLight } from './toneCurve';

type Three = readonly [number, number, number];

const DEG = Math.PI / 180;
/** Directions around the horizon that have a colour of their own. */
const RING = 64;
/** Seconds in which a photo that has just arrived takes the place of the painted sky. */
const FADE_IN = 1.5;
/** What gives the evening its look. */
export const LOOK = {
  /** Strength of the sun at noon and at sunset. The eye gets used to the evening, so its sun is not weaker. */
  noon: 5.4, evening: 11,
  /** How much of red, green and blue one thickness of the air takes away. */
  airTakes: [0.05, 0.09, 0.15] as [number, number, number],
  /** Light of the photographed sky, compared with that of the painted one. */
  sky: 1,
  /** How much stronger the light of the painted sky is by day, so that shade under trees is not black. */
  day: 1.3,
  /** Colour of that light: 1 as in the photo, 0 grey. The eye takes the blue out of a shade that fills half of what it sees. */
  skyColor: 0.3,
  /** Share of the light on the ground that comes back up from it. */
  back: 0.24,
};
/** What fogs the view a little at any distance, per metre. By day the air is clear up to `near`, about 270 m. */
const THIN_HAZE = { noon: 0.00001, evening: 0.00055 };

/** Reads the light of the sky in a direction. Needs the uniforms of `RealSky`. */
export const REAL_SKY = /* glsl */ `
uniform sampler2D uPhoto;
uniform sampler2D uRing;
/** Share of the photo in the sky. */
uniform float uPhotoShare;
uniform float uPhotoLevel;
/** Turn of the photo as a share of a circle, and the height of its lowest row, radians. */
uniform vec2 uPhotoTurn;
/** Height of the sun in the game, and how much higher it is than in the photo, radians. */
uniform vec2 uPhotoSun;
uniform float uExposure;
${TO_LIGHT}
float azimuthOf(vec3 d) { return atan(d.z, d.x) * 0.15915494; }
vec3 horizonLight(vec3 d) { return textureLod(uRing, vec2(azimuthOf(d), 0.5), 0.0).rgb; }
vec3 photoLight(vec3 d, float lod) {
  float height = asin(clamp(d.y, -1.0, 1.0));
  // The part around the sun is stretched, so that it stands where the game's sun is.
  height -= uPhotoSun.y * (height < uPhotoSun.x ? max(height, 0.0) / uPhotoSun.x : 1.0 - smoothstep(uPhotoSun.x, uPhotoSun.x + 0.6, height));
  vec2 at = vec2(azimuthOf(d) + uPhotoTurn.x, 1.0 - (1.5707963 - height) / (1.5707963 - uPhotoTurn.y));
  vec3 c = textureLod(uPhoto, at, lod).rgb;
  return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.02) * uPhotoLevel;
}`;

export interface SkyState {
  /** Towards the sun, also when it is below the horizon. */
  readonly sun: { readonly x: number; readonly y: number; readonly z: number };
  /** The painted sky in final colours. */
  readonly horizon: Color;
  readonly glow: number;
  readonly darkness: number;
  readonly clouds: number;
  readonly dust: number;
  readonly haze: number;
  /** Share of the sun's light that gets through clouds, dust and haze. */
  readonly direct: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly exposure: number;
}

/**
 * The sky of the Ultra level. In a clear evening it is a photo, at all other times the painted one of the lower levels turned
 * into light. The same picture lights the city: from above and from the side of the sun by two hemisphere lights, which
 * every material understands, and in mirrors by world/reflections.ts.
 */
export class RealSky {
  readonly uniforms: Record<string, IUniform>;
  readonly material: ShaderMaterial;
  readonly air: Air;
  readonly #scene: Scene;
  /** More light from the side of the sun and less from the other one. */
  readonly #side = new HemisphereLight();
  readonly #ring: DataTexture;
  readonly #ringData = new Uint16Array(RING * 4);
  #photo: SkyPhoto | null = null;
  #loading = false;
  #gone = false;
  #arrived = 0;
  /** Light on level ground, on a wall that faces the sun, and on one that faces away. */
  #lit: readonly [Three, Three, Three] | null = null;
  readonly #a = new Color();
  readonly #b = new Color();

  constructor(scene: Scene, vertexShader: string, painted: { readonly functions: string; readonly uniforms: Record<string, IUniform> }) {
    this.#scene = scene;
    this.#ring = new DataTexture(this.#ringData, RING, 1, RGBAFormat, HalfFloatType);
    this.#ring.wrapS = RepeatWrapping;
    this.#ring.wrapT = ClampToEdgeWrapping;
    this.#ring.magFilter = this.#ring.minFilter = LinearFilter;
    this.uniforms = {
      uPhoto: { value: null }, uRing: { value: this.#ring }, uPhotoShare: { value: 0 }, uPhotoLevel: { value: 1 },
      uPhotoTurn: { value: new Vector2(0, -0.07) }, uPhotoSun: { value: new Vector2(0.15, 0) }, uExposure: { value: 1 }, uDisc: { value: new Color() },
    };
    this.air = { near: 0, far: 1, thin: THIN_HAZE.noon, ring: this.#ring };
    this.material = new ShaderMaterial({
      uniforms: { ...painted.uniforms, ...this.uniforms },
      vertexShader,
      fragmentShader: /* glsl */ `
${painted.functions}
${REAL_SKY}
uniform vec3 uDisc;
void main() {
  vec3 d = normalize(vDirection);
  vec3 light = toLight(paintedSky(d), uExposure);
  if (uPhotoShare > 0.0) light = mix(light, photoLight(d, 0.0), uPhotoShare);
  // The lowest part has the colour of the haze, so that distant buildings melt into it.
  light = mix(horizonLight(d), light, smoothstep(0.0, 0.07, d.y));
  float sun = dot(d, uSun);
  light += uDisc * (smoothstep(0.99994, 0.99997, sun) * 90.0 + pow(max(sun, 0.0), 900.0) * 1.5) * smoothstep(-0.01, 0.01, d.y);
  gl_FragColor = vec4(min(light, 200.0), 1.0);
}`,
      side: BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    });
  }

  /** Puts its lights into the scene and begins to load the photo. */
  show(): void {
    this.#scene.add(this.#side);
    if (this.#loading) return;
    this.#loading = true;
    SkyPhoto.load('sunset').then(
      (photo) => {
        if (this.#gone) return photo.dispose();
        const { azimuth } = photo.facts.sun;
        this.#photo = photo;
        this.uniforms['uPhoto']!.value = photo.texture satisfies Texture;
        const x = Math.cos(azimuth * DEG), z = Math.sin(azimuth * DEG);
        this.#lit = [lightOn(photo.facts, 0, 1, 0), lightOn(photo.facts, x, 0, z), lightOn(photo.facts, -x, 0, -z)];
        this.uniforms['uPhotoTurn']!.value.y = photo.facts.lowest * DEG;
      },
      (error: unknown) => {
        // The painted sky stays. Choosing Ultra again tries once more.
        this.#loading = false;
        console.warn('The photo of the sky did not load', error);
      },
    );
  }

  hide(): void {
    this.#side.removeFromParent();
  }

  /** Changes the lights that sky.ts has already set for the painted sky. */
  apply(state: SkyState, sun: Light, ambient: Hemisphere): void {
    const { uniforms: u } = this;
    const flat = Math.hypot(state.sun.x, state.sun.z), height = Math.atan2(state.sun.y, flat);
    this.#arrived = this.#photo ? Math.min(1, this.#arrived + 1 / (60 * FADE_IN)) : 0;
    const evening = smoothstep(-4, 1, height / DEG) * (1 - smoothstep(14, 22, height / DEG));
    const open = (1 - smoothstep(0.25, 0.65, state.clouds)) * (1 - smoothstep(0, 0.5, state.dust)) * (1 - state.haze);
    const share = this.#arrived * evening * open;
    // The light that comes from everywhere, without the sun.
    const level = (luminance(ambient.color) * ambient.intensity * (1 + (LOOK.sky - 1) * share)) / Math.PI;
    u['uExposure']!.value = state.exposure;
    ambient.intensity *= 1 + (LOOK.day - 1) * smoothstep(0.05, 0.3, state.sun.y) * (1 - share);
    u['uPhotoShare']!.value = share;
    u['uPhotoLevel']!.value = (this.#photo?.facts.scale ?? 1) * level;

    if (state.sun.y > -0.02) {
      const thickness = 1 / (Math.max(0, Math.sin(height)) + 0.15 * (Math.max(0, height / DEG) + 3.885) ** -1.253);
      const [r, g, b] = LOOK.airTakes.map((t) => Math.exp(-t * thickness)) as [number, number, number];
      const rising = smoothstep(-0.02, 0.05, state.sun.y);
      sun.color.setRGB(r, g, b);
      sun.intensity = (LOOK.noon + (LOOK.evening - LOOK.noon) * state.glow) * state.direct * rising;
      u['uDisc']!.value.copy(sun.color).multiplyScalar(state.direct * rising);
    } else {
      u['uDisc']!.value.set(0);
    }

    const { facts } = this.#photo ?? {};
    const side = this.#side;
    side.intensity = share;
    if (facts) {
      const azimuth = Math.atan2(state.sun.z, state.sun.x);
      u['uPhotoTurn']!.value.x = facts.sun.azimuth / 360 - azimuth / (2 * Math.PI);
      const shown = Math.min(14, Math.max(3, height / DEG));
      u['uPhotoSun']!.value.set(shown * DEG, (shown - facts.sun.elevation) * DEG);
    }
    if (facts && this.#lit && share > 0) {
      const [top, towards, away] = this.#lit.map((l) => paler(l, LOOK.skyColor)) as [Three, Three, Three];
      const back = LOOK.back * Math.max(0, state.sun.y) * sun.intensity;
      const wall = (c: number): number => ((towards[c]! + away[c]!) / 2) * level + 0.5 * (LOOK.back * top[c]! * level + back * sun.color.toArray()[c]!);
      // Its own colour times its intensity is the light, so the intensity becomes 1.
      ambient.color.multiplyScalar(ambient.intensity * (1 - share)).add(this.#a.setRGB(top[0]!, top[1]!, top[2]!).multiplyScalar(level * share));
      // A hemisphere light gives a wall the mean of both colours.
      this.#a.setRGB(...([0, 1, 2].map((c) => Math.max(0.1 * top[c]! * level, 2 * wall(c) - top[c]! * level)) as [number, number, number]));
      ambient.groundColor.multiplyScalar(ambient.intensity * (1 - share)).add(this.#a.multiplyScalar(share));
      ambient.intensity = 1;
      const half = (c: number): number => ((towards[c]! - away[c]!) / 2) * level;
      side.color.setRGB(half(0), half(1), half(2));
      side.groundColor.setRGB(-half(0), -half(1), -half(2));
      side.position.set(state.sun.x / flat, 0, state.sun.z / flat);
    }
    this.#paintRing(state, share, level);
    Object.assign(this.air, { near: state.fogNear, far: state.fogFar, thin: THIN_HAZE.noon + (THIN_HAZE.evening - THIN_HAZE.noon) * state.glow });
  }

  dispose(): void {
    this.#gone = true;
    this.hide();
    this.#photo?.dispose();
    this.#ring.dispose();
    this.#side.dispose();
    this.material.dispose();
  }

  /** Colour of the haze in every direction: that of the sky behind it. */
  #paintRing(state: SkyState, share: number, level: number): void {
    toLight(this.#a, state.horizon, state.exposure);
    const facts = this.#photo?.facts;
    for (let i = 0; i < RING; i++) {
      const c = this.#b.copy(this.#a);
      if (facts && share > 0) {
        const { columns, rows, light } = facts;
        const at = (((i + 0.5) / RING + this.uniforms['uPhotoTurn']!.value.x + 1) % 1) * columns - 0.5;
        const left = Math.floor(at), part = at - left;
        const read = (channel: number): number => {
          const from = (rows - 1) * columns;
          const l = light[(from + ((left + columns) % columns)) * 3 + channel]!, r = light[(from + ((left + 1) % columns)) * 3 + channel]!;
          return (l + (r - l) * part) * level;
        };
        c.multiplyScalar(1 - share);
        c.r += read(0) * share;
        c.g += read(1) * share;
        c.b += read(2) * share;
      }
      this.#ringData.set([c.r, c.g, c.b, 1].map(DataUtils.toHalfFloat), i * 4);
    }
    this.#ring.needsUpdate = true;
  }
}

/** The same brightness with less colour. */
function paler([r, g, b]: Three, color: number): Three {
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [grey + (r - grey) * color, grey + (g - grey) * color, grey + (b - grey) * color];
}
const luminance = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

