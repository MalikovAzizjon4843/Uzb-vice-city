import type { CityBounds } from '../contracts/city';
import type { FlatPoints } from '../contracts/geo';
import type { MapMarker, MapOverlay } from '../contracts/hud';
import type { LandmarkIcon } from '../contracts/landmark';
import type { Landmark, LoadedBlock } from '../contracts/world';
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
export class Minimap implements MapOverlay {
  readonly canvas = document.createElement('canvas');
  readonly #ctx = this.canvas.getContext('2d');
  readonly #tiles: RoadTiles;
  readonly #bounds: CityBounds;
  readonly #observer: ResizeObserver;
  readonly #landmarks: readonly Landmark[];
  #route: FlatPoints | null = null;
  #markers: readonly MapMarker[] = [];

  constructor(blocks: ReadonlyMap<string, LoadedBlock>, bounds: CityBounds, landmarks: readonly Landmark[]) {
    this.#landmarks = landmarks;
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

  setRoute(points: FlatPoints | null): void {
    this.#route = points;
  }

  setMarkers(markers: readonly MapMarker[]): void {
    this.#markers = markers;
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

    if (this.#route) drawRoute(ctx, this.#route, (half * 0.075) / scale);

    ctx.setTransform(1, 0, 0, 1, half, half);
    drawNorth(ctx, heading, half);
    // Below the markers, which matter more. Only those on the map: many on its edge would hide the target.
    for (const place of this.#landmarks) {
      const p = placeMarker(place, { x, z, heading, radius });
      if (Math.hypot(place.x - x, place.z - z) < radius) drawLandmark(ctx, place.icon, p.x * half, p.y * half, half * MARKER_SIZE);
    }
    for (const marker of this.#markers) {
      const p = placeMarker(marker, { x, z, heading, radius });
      if (marker.kind === 'racer') {
        if (Math.hypot(marker.x - x, marker.z - z) < radius) drawRacer(ctx, marker.color, p.x * half, p.y * half, half * 0.07);
        continue;
      }
      drawMarker(ctx, marker.kind, p.x * half, p.y * half, half * MARKER_SIZE);
    }
    drawCar(ctx, size * 0.055);
  }

  dispose(): void {
    this.#observer.disconnect();
    this.#tiles.dispose();
    this.canvas.remove();
  }
}

/** Radius of a marker, with the radius of the map as 1. */
const MARKER_SIZE = 0.13;

/** Where a marker goes on a map with radius 1 and the heading up. One that is too far away stays on the edge. */
export function placeMarker({ x, z }: { readonly x: number; readonly z: number }, pose: MinimapPose): { x: number; y: number } {
  const dx = (x - pose.x) / pose.radius, dz = (z - pose.z) / pose.radius;
  const cos = Math.cos(pose.heading), sin = Math.sin(pose.heading);
  const scale = Math.min(1, (1 - MARKER_SIZE) / Math.max(Math.hypot(dx, dz), 1e-6));
  return { x: (dx * cos + dz * sin) * scale, y: (dz * cos - dx * sin) * scale };
}

function drawRoute(ctx: CanvasRenderingContext2D, points: FlatPoints, width: number): void {
  ctx.beginPath();
  for (let i = 0; i + 1 < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0b1f26';
  ctx.lineWidth = width * 1.7;
  ctx.stroke();
  ctx.strokeStyle = '#4c9dff';
  ctx.lineWidth = width;
  ctx.stroke();
}

function drawMarker(ctx: CanvasRenderingContext2D, kind: 'person' | 'flag', x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = kind === 'person' ? '#ffc21a' : '#4ade80';
  ctx.fill();
  ctx.lineWidth = r * 0.22;
  ctx.strokeStyle = ctx.fillStyle = '#0b1f26';
  ctx.stroke();
  ctx.beginPath();
  if (kind === 'person') {
    ctx.arc(x, y - r * 0.3, r * 0.26, 0, Math.PI * 2);
    ctx.moveTo(x + r * 0.5, y + r * 0.55);
    ctx.arc(x, y + r * 0.55, r * 0.5, 0, Math.PI, true);
    ctx.fill();
    return;
  }
  ctx.rect(x - r * 0.4, y - r * 0.6, r * 0.16, r * 1.2);
  ctx.moveTo(x - r * 0.24, y - r * 0.6);
  ctx.lineTo(x + r * 0.55, y - r * 0.25);
  ctx.lineTo(x - r * 0.24, y + r * 0.1);
  ctx.fill();
}

/** A small silhouette on a turquoise disc. */
function drawLandmark(ctx: CanvasRenderingContext2D, icon: LandmarkIcon, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0e7f8c';
  ctx.fill();
  ctx.lineWidth = r * 0.18;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  if (icon === 'dome') {
    ctx.moveTo(x, y - r * 0.68);
    ctx.quadraticCurveTo(x + r * 0.62, y - r * 0.2, x + r * 0.36, y + r * 0.12);
    ctx.lineTo(x - r * 0.36, y + r * 0.12);
    ctx.quadraticCurveTo(x - r * 0.62, y - r * 0.2, x, y - r * 0.68);
    ctx.rect(x - r * 0.5, y + r * 0.2, r, r * 0.34);
    ctx.fill();
    return;
  }
  if (icon === 'columns') {
    ctx.moveTo(x, y - r * 0.65);
    ctx.lineTo(x + r * 0.62, y - r * 0.25);
    ctx.lineTo(x - r * 0.62, y - r * 0.25);
    for (const at of [-0.5, -0.09, 0.32]) ctx.rect(x + r * at, y - r * 0.18, r * 0.18, r * 0.5);
    ctx.rect(x - r * 0.6, y + r * 0.38, r * 1.2, r * 0.16);
    ctx.fill();
    return;
  }
  if (icon === 'clock') {
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + r * 0.3, y + r * 0.14);
    ctx.lineWidth = r * 0.17;
    ctx.strokeStyle = '#0e7f8c';
    ctx.stroke();
    return;
  }
  ctx.rect(x - r * 0.3, y - r * 0.6, r * 0.6, r * 1.15);
  ctx.fill();
  ctx.fillStyle = '#0e7f8c';
  for (let row = 0; row < 3; row++) ctx.fillRect(x - r * 0.19, y + r * (-0.44 + row * 0.33), r * 0.38, r * 0.14);
}

function drawRacer(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = r * 0.45;
  ctx.strokeStyle = '#0b1f26';
  ctx.stroke();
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
