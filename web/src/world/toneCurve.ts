import { Color, Matrix3 } from 'three';

/**
 * The way back through the tone mapping of three.js (ACES): from a colour on the screen to the light that gives it. The
 * sky of the lower levels is painted in final colours, and where everything is light those have to become light too.
 */
const INPUT = new Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const OUTPUT = new Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
/** White would need endless light. */
const BRIGHTEST = 0.94;

const undo = (y: number): number => {
  const a = 1 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = -(0.000090537 + 0.238081 * y);
  return Math.max(0, (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a));
};

/** Changes and returns `out`. Both colours are linear. */
export function toLight(out: Color, shown: Color, exposure: number): Color {
  out.copy(shown).applyMatrix3(OUTPUT);
  const clamp = (v: number): number => undo(Math.min(BRIGHTEST, Math.max(0, v)));
  out.setRGB(clamp(out.r), clamp(out.g), clamp(out.b)).applyMatrix3(INPUT);
  return out.setRGB(Math.max(0, out.r), Math.max(0, out.g), Math.max(0, out.b)).multiplyScalar(0.6 / exposure);
}

const glsl = (m: Matrix3): string => `mat3(${m.elements.map((v) => v.toFixed(6)).join(', ')})`;

/** The same for shaders. */
export const TO_LIGHT = /* glsl */ `
vec3 toLight(vec3 shown, float exposure) {
  vec3 y = clamp(${glsl(OUTPUT)} * shown, 0.0, ${BRIGHTEST});
  vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = -(0.000090537 + 0.238081 * y);
  return max(${glsl(INPUT)} * ((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a)), 0.0) * 0.6 / exposure;
}`;
