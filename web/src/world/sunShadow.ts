import type { Camera, Frustum, Light, Matrix4, Object3D, OrthographicCamera, Vector4 } from 'three';
import { Matrix4 as Matrix, PerspectiveCamera, ShaderChunk, Vector3 } from 'three';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';

/** Radius of what each map covers, metres. Constant, so that a shadow keeps its texels when the view widens with speed. */
export const NEAR_RADIUS = 32;
export const FAR_RADIUS = 180;
/** Texels on each side of one map. Both lie side by side in one texture, twice as wide. */
const MAP_SIZE = 2048;
/** Share of a map's depth that blends into the next one, or into no shadow. */
const FADE = 0.15;
/** Texels around each map that the filter may read, or it would see the other map. */
const MARGIN = 4;
/** Shadow casters are looked for this far towards the sun, and as far behind. */
const SUN_DISTANCE = 400;
/** How much closer to the light a surface is taken than it is, in texels. Stops it from shading itself. */
const BIAS_TEXELS = 0.6;

/** The renderer reads these, but the type declarations leave them out. */
interface CascadeInternals {
  readonly _cameras: readonly OrthographicCamera[];
  readonly _matrices: readonly Matrix4[];
  readonly _frustums: readonly Frustum[];
  readonly _viewports: readonly Vector4[];
  /** From, to and start of the fade, as distances in front of the camera. */
  readonly _cascadeData: readonly Vector4[];
  _updateMatrix(camera: OrthographicCamera, matrix: Matrix4, frustum: Frustum, viewport: Vector4): void;
}

/**
 * How far a view may reach so that a ball of this radius holds all of it, and how far ahead the middle of the ball is.
 * `slope` is the distance of a screen corner from the middle at depth 1.
 */
export function ballOver(radius: number, slope: number): { readonly reach: number; readonly center: number } {
  if (slope <= 1) return { reach: (2 * radius) / (1 + slope * slope), center: radius };
  return { reach: radius / slope, center: radius / slope };
}

/**
 * Two shadow maps: a sharp one for what is close to the camera and a wide one behind it. three.js fits its own two to
 * the depth of the view, which spends most of the sharp one on places far from the car.
 */
export class CitySunShadow extends SunLightShadow {
  readonly #toLight = new Matrix();
  readonly #fromLight = new Matrix();
  readonly #direction = new Vector3();
  readonly #forward = new Vector3();
  readonly #center = new Vector3();
  /** What was asked for. The renderer may lower `mapSize`. */
  #wanted = MAP_SIZE;
  #farRadius = FAR_RADIUS;

  constructor() {
    super();
    this.mapSize.set(MAP_SIZE, MAP_SIZE);
    this.normalBias = 0.02;
  }

  /** Texels on each side of one map, and how far the wide one reaches. Free to call every frame. */
  resize(mapSize: number, farRadius: number): void {
    this.#farRadius = farRadius;
    if (mapSize === this.#wanted) return;
    this.#wanted = mapSize;
    this.mapSize.set(mapSize, mapSize);
  }

  override updateMatrices(light: Light, view?: Camera): void {
    if (!(view instanceof PerspectiveCamera)) return;
    const self = this as unknown as CascadeInternals;
    const up = Math.tan((view.getEffectiveFOV() * Math.PI) / 360);
    const slope = Math.hypot(up, up * view.aspect);

    this.#direction.setFromMatrixPosition(light.matrixWorld).normalize();
    this.#fromLight.lookAt(this.#direction, ORIGIN, UP);
    this.#toLight.copy(this.#fromLight).transpose();
    view.getWorldDirection(this.#forward);

    // The device may allow less than what was asked for, and the renderer then lowers mapSize.
    const size = this.mapSize.x;
    const inset = MARGIN / size;
    let from = -1e10;
    [NEAR_RADIUS, this.#farRadius].forEach((radius, i) => {
      const { reach, center } = ballOver(radius, slope);
      const fade = reach * (1 - FADE);
      self._cascadeData[i]!.set(from, reach, fade, 0);
      from = fade;

      // Move in whole texels, or the edges of shadows would crawl while driving. One more on each side makes up for it.
      const texel = (2 * radius) / (size - 2 * MARGIN - 2);
      const middle = this.#center.setFromMatrixPosition(view.matrixWorld).addScaledVector(this.#forward, center);
      middle.applyMatrix4(this.#toLight);
      middle.x = Math.round(middle.x / texel) * texel;
      middle.y = Math.round(middle.y / texel) * texel;
      middle.z += SUN_DISTANCE;

      const camera = self._cameras[i]!;
      camera.position.copy(middle.applyMatrix4(this.#fromLight));
      camera.quaternion.setFromRotationMatrix(this.#fromLight);
      camera.left = camera.bottom = -radius - texel;
      camera.right = camera.top = radius + texel;
      camera.near = 1;
      camera.far = 2 * SUN_DISTANCE;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      const viewport = self._viewports[i]!.set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset);
      const matrix = self._matrices[i]!;
      self._updateMatrix(camera, matrix, self._frustums[i]!, viewport);
      // Here and not in `bias`, because the two maps need different ones.
      matrix.elements[14]! -= (BIAS_TEXELS * texel) / (camera.far - camera.near);
    });
  }
}

const ORIGIN = new Vector3();
const UP: Object3D['up'] = new Vector3(0, 1, 0);

/**
 * Edges of shadows without steps and grain: a 5 x 5 tent filter in nine reads, after Ignacio Castaño's "Shadow Mapping
 * Summary". three.js takes five random ones, which leaves noise.
 */
const SMOOTH_SHADOW = /* glsl */ `
vec2 size = vec2( textureSize( shadowMap, 0 ) );
vec2 at = shadowCoord.xy * size;
vec2 base = floor( at + 0.5 );
vec2 s = at + 0.5 - base;
base = ( base - 0.5 ) / size;
vec3 wx = vec3( 4.0 - 3.0 * s.x, 7.0, 1.0 + 3.0 * s.x );
vec3 wy = vec3( 4.0 - 3.0 * s.y, 7.0, 1.0 + 3.0 * s.y );
vec3 ox = vec3( ( 3.0 - 2.0 * s.x ) / wx.x - 2.0, ( 3.0 + s.x ) / 7.0, s.x / wx.z + 2.0 ) / size.x;
vec3 oy = vec3( ( 3.0 - 2.0 * s.y ) / wy.x - 2.0, ( 3.0 + s.y ) / 7.0, s.y / wy.z + 2.0 ) / size.y;
#define LIT( i, j ) wx[ i ] * wy[ j ] * texture( shadowMap, vec3( base + vec2( ox[ i ], oy[ j ] ), shadowCoord.z ) )
shadow = ( LIT( 0, 0 ) + LIT( 1, 0 ) + LIT( 2, 0 ) + LIT( 0, 1 ) + LIT( 1, 1 ) + LIT( 2, 1 ) + LIT( 0, 2 ) + LIT( 1, 2 ) + LIT( 2, 2 ) ) / 144.0;
#undef LIT
`;

/** three.js's filter for ordinary shadow maps: from the texel size to the average of the samples. */
const STOCK_FILTER = /vec2 texelSize = vec2\( 1\.0 \) \/ shadowMapSize;(?:(?!texelSize = )[\s\S])*?vogelDiskSample\( 4, 5, phi \)[\s\S]*?\) \* 0\.2;/;

/** Has to run before the first material is compiled. */
export function smoothShadowEdges(): void {
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes(SMOOTH_SHADOW)) return;
  if (!STOCK_FILTER.test(chunk)) throw new Error('three.js has changed its shadow filter');
  ShaderChunk.shadowmap_pars_fragment = chunk.replace(STOCK_FILTER, SMOOTH_SHADOW);
}
