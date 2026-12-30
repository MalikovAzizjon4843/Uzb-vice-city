import type { Camera, IUniform, Scene, Texture, WebGLRenderer } from 'three';
import type { WeatherState } from '../../contracts/weather';
import type { PlantAssets } from './assets';
import { loadPlants } from './assets';
import { Grass } from './grass';
import type { PlantUniforms } from './materials';
import { plantUniforms } from './materials';
import { PlantField } from './plantField';

/** Everything that grows on the Ultra level. This folder is loaded only when the level is chosen. */
export class Plants {
  readonly field: PlantField;
  readonly #grass: Grass;
  readonly #assets: PlantAssets;
  readonly #uniforms: PlantUniforms;

  static async load(scene: Scene, renderer: WebGLRenderer, world: Record<string, IUniform>, around: Texture): Promise<() => Plants> {
    const assets = await loadPlants();
    return () => new Plants(scene, renderer, assets, plantUniforms(world, around));
  }

  private constructor(scene: Scene, renderer: WebGLRenderer, assets: PlantAssets, uniforms: PlantUniforms) {
    this.#assets = assets;
    this.#uniforms = uniforms;
    this.field = new PlantField(scene, renderer, assets, uniforms);
    this.#grass = new Grass(scene, renderer, uniforms);
  }

  update(frameDt: number, camera: Camera, weather: WeatherState, shadows: boolean): void {
    const { uEye, uTime, uWind } = this.#uniforms;
    uEye.value.setFromMatrixPosition(camera.matrixWorld);
    uTime.value = (uTime.value + frameDt) % 3600;
    const strength = 0.45 + 0.5 * weather.rain + 0.7 * weather.dust;
    uWind.value.set(0.85 * strength, 0.5 * strength);
    this.field.update(camera, shadows);
    this.#grass.update(camera);
  }

  /** Runs `draw` with every tree as a photo and without grass, for pictures in which nobody looks closely. */
  asPhotos(draw: () => void): void {
    this.#uniforms.uOnlyPhotos.value = true;
    this.#grass.visible = this.field.modelsVisible = false;
    draw();
    this.#grass.visible = this.field.modelsVisible = true;
    this.#uniforms.uOnlyPhotos.value = false;
  }

  /** Blocks came or went, and the ground around the camera may look different. */
  groundChanged(): void {
    this.#grass.groundChanged();
  }

  dispose(): void {
    this.field.dispose();
    this.#grass.dispose();
    this.#assets.dispose();
  }
}
