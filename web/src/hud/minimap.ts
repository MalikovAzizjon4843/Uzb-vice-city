import type { CityBounds } from '../contracts/city';
import type { LoadedBlock } from '../contracts/world';
import { RoadTiles } from './roadTiles';

const MAX_PIXEL_RATIO = 2;
/** How far around the car tiles are kept ready, metres. More than the widest view. */
const REACH = 260;

export interface MinimapPose {
  readonly x: number;
  readonly z: number;
  /** Compass heading, radians. */
  readonly heading: number;
  /** Metres from the car to the edge. */
  readonly radius: number;
}

/** Round map with the car in the middle and its heading up. */
export class Minimap {
  readonly canvas = document.createElement('canvas');
  readonly #ctx = this.canvas.getContext('2d');
  readonly #tiles: RoadTiles;
  readonly #bounds: CityBounds;
  readonly #observer: ResizeObserver;

  constructor(blocks: ReadonlyMap<string, LoadedBlock>, bounds: CityBounds) {
    this.#tiles = new RoadTiles(blocks);
    this.#bounds = bounds;
    this.canvas.className = 'hud-map';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Xarita');
    this.#observer = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
      this.canvas.width = this.canvas.height = Math.round(this.canvas.clientWidth * ratio);
    });
    this.#observer.observe(this.canvas);
  }

  draw({ x, z, heading, radius }: MinimapPose): void {
    this.#tiles.update(x, z, REACH);
    const ctx = this.#ctx;
    const size = this.canvas.width;
    if (!ctx || size === 0) return;
    const half = size / 2;
    const scale = half / radius;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    // East is +x and south is +y, like the canvas, so only the turn and the scale are needed.
    ctx.translate(half, half);
    ctx.rotate(-heading);
    ctx.scale(scale, scale);
    ctx.translate(-x, -z);
    this.#tiles.paint(ctx);
    const { minX, minZ, maxX, maxZ } = this.#bounds;
    ctx.strokeStyle = '#e4572e';
    ctx.lineWidth = 2.5 / scale;
    ctx.strokeRect(minX, minZ, maxX - minX, maxZ - minZ);

    ctx.setTransform(1, 0, 0, 1, half, half);
    drawCar(ctx, size * 0.055);
    drawNorth(ctx, heading, half);
  }

  dispose(): void {
    this.#observer.disconnect();
    this.#tiles.dispose();
    this.canvas.remove();
  }
}

function drawCar(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.25);
  ctx.lineTo(r * 0.9, r);
  ctx.lineTo(0, r * 0.5);
  ctx.lineTo(-r * 0.9, r);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0b1f26';
  ctx.lineWidth = r * 0.7;
  ctx.stroke();
  ctx.fillStyle = '#2dd4bf';
  ctx.fill();
}

/** "Sh" for shimol, north, moves around the edge. */
function drawNorth(ctx: CanvasRenderingContext2D, heading: number, half: number): void {
  const r = half * 0.14;
  const x = -Math.sin(heading) * (half - r * 1.35);
  const y = -Math.cos(heading) * (half - r * 1.35);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1f26';
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${r * 1.15}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Sh', x, y + r * 0.06);
}
