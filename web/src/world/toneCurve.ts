import { Color, Matrix3 } from 'three';

/**
 * Tone mapping of the Ultra level: AgX, as in three.js and Filament, with more contrast and colour. ACES, which the lower
 * levels use, turns bright red into orange. `toLight` is the way back, from a colour on the screen to the light that gives it:
 * the sky of the lower levels is painted in final colours, and where everything is light those have to become light too.
 */
const TO_WIDE = new Matrix3().set(0.6274, 0.3293, 0.0433, 0.0691, 0.9195, 0.0113, 0.0164, 0.088, 0.8956);
const INSET = new Matrix3().set(0.856627153, 0.095121241, 0.048251606, 0.137318973, 0.761241991, 0.101439036, 0.111898213, 0.076799419, 0.811302368);
const OUTSET = new Matrix3().set(1.127100582, -0.110606643, -0.016493939, -0.141329763, 1.157823702, -0.016493939, -0.141329763, -0.110606643, 1.251936407);
const MIN_EV = -12.47393;
const MAX_EV = 4.026069;
/** Brighter than plain AgX, whose middle grey is dark next to that of the lower levels. */
const EXPOSURE = 1.25;
const CONTRAST = 1.38;
const SATURATION = 1.42;
/** White would need endless light. */
const BRIGHTEST = 0.94;

const IN = INSET.clone().multiply(TO_WIDE);
const FROM_WIDE = TO_WIDE.clone().invert();
const BACK_OUT = OUTSET.clone().invert();
const BACK_IN = IN.clone().invert();

const curve = (x: number): number => ((((((15.5 * x - 40.14) * x + 31.96) * x - 6.868) * x + 0.4298) * x + 0.1191) * x - 0.00232);
/** Halves the interval, because the curve has no short way back. */
function undoCurve(y: number): number {
  let low = 0, high = 1;
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2;
    if (curve(middle) < y) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
const each = (c: Color, change: (v: number) => number): Color => c.setRGB(change(c.r), change(c.g), change(c.b));
const saturate = (c: Color, by: number): Color => {
  const grey = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return each(c, (v) => grey + (v - grey) * by);
};

/** What the last pass does to light, for tests. Changes and returns `out`. Both colours are linear. */
export function toShown(out: Color, light: Color, exposure: number): Color {
  out.copy(light).multiplyScalar(exposure * EXPOSURE).applyMatrix3(IN);
  each(out, (v) => Math.max(0, curve(Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) - MIN_EV) / (MAX_EV - MIN_EV))))) ** CONTRAST);
  saturate(out, SATURATION).applyMatrix3(OUTSET);
  each(out, (v) => Math.max(0, v) ** 2.2).applyMatrix3(FROM_WIDE);
  return each(out, (v) => Math.min(1, Math.max(0, v)));
}

/** Changes and returns `out`. Both colours are linear. */
export function toLight(out: Color, shown: Color, exposure: number): Color {
  each(out.copy(shown), (v) => Math.min(BRIGHTEST, v)).applyMatrix3(TO_WIDE);
  each(out, (v) => Math.max(0, v) ** (1 / 2.2)).applyMatrix3(BACK_OUT);
  saturate(out, 1 / SATURATION);
  each(out, (v) => 2 ** (undoCurve(Math.max(0, v) ** (1 / CONTRAST)) * (MAX_EV - MIN_EV) + MIN_EV)).applyMatrix3(BACK_IN);
  return each(out, (v) => Math.max(0, v) / (exposure * EXPOSURE));
}

const glsl = (m: Matrix3): string => `mat3(${m.elements.map((v) => v.toFixed(7)).join(', ')})`;
const float = (v: number): string => v.toFixed(6);
const CURVE = /* glsl */ `
vec3 toneCurve(vec3 x) { return (((((15.5 * x - 40.14) * x + 31.96) * x - 6.868) * x + 0.4298) * x + 0.1191) * x - 0.00232; }
vec3 toneSaturate(vec3 c, float by) { return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, by); }
`;

/** Shader versions of `toShown` and `toLight`. */
export const TO_SHOWN = /* glsl */ `${CURVE}
vec3 toShown(vec3 light, float exposure) {
  vec3 c = log2(max(${glsl(IN)} * light * exposure * ${float(EXPOSURE)}, 1e-10));
  c = pow(max(toneCurve(clamp((c - ${float(MIN_EV)}) / ${float(MAX_EV - MIN_EV)}, 0.0, 1.0)), 0.0), vec3(${float(CONTRAST)}));
  c = pow(max(${glsl(OUTSET)} * toneSaturate(c, ${float(SATURATION)}), 0.0), vec3(2.2));
  return clamp(${glsl(FROM_WIDE)} * c, 0.0, 1.0);
}`;
export const TO_LIGHT = /* glsl */ `${CURVE}
vec3 toLight(vec3 shown, float exposure) {
  vec3 c = pow(max(${glsl(TO_WIDE)} * min(shown, ${BRIGHTEST}), 0.0), vec3(1.0 / 2.2));
  c = pow(max(toneSaturate(${glsl(BACK_OUT)} * c, ${float(1 / SATURATION)}), 0.0), vec3(${float(1 / CONTRAST)}));
  vec3 low = vec3(0.0), high = vec3(1.0);
  for (int i = 0; i < 11; i++) {
    vec3 middle = 0.5 * (low + high), above = step(c, toneCurve(middle));
    high = mix(high, middle, above);
    low = mix(middle, low, above);
  }
  c = exp2(0.5 * (low + high) * ${float(MAX_EV - MIN_EV)} + ${float(MIN_EV)});
  return max(${glsl(BACK_IN)} * c, 0.0) / (exposure * ${float(EXPOSURE)});
}`;
