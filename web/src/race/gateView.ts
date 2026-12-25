import type { Scene } from 'three';
import { CanvasTexture, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from 'three';
import { headingToYaw } from '../contracts/geo';
import type { RaceGate } from '../contracts/race';
import { box } from '../traffic/shapes';

const POST_HEIGHT = 7;
const BANNER_HEIGHT = 1.3;
const NEXT = new Color(0xffc21a);
const LATER = new Color(0x4c9dff);
/** Metres of one repetition of the pattern. */
const PATTERN = 2.6;

/** The next gate and the one after it: two posts with a banner. Four draw calls. */
export class GateView {
  readonly #gates: readonly [Gate, Gate];

  constructor(scene: Scene) {
    this.#gates = [new Gate(NEXT), new Gate(LATER)];
    for (const gate of this.#gates) scene.add(gate.root);
  }

  /** Null hides it. `finish` paints the chequered flag. */
  show(next: RaceGate | null, nextIsFinish: boolean, later: RaceGate | null, laterIsFinish: boolean): void {
    this.#gates[0].place(next, nextIsFinish);
    this.#gates[1].place(later, laterIsFinish);
  }

  dispose(): void {
    for (const gate of this.#gates) gate.dispose();
  }
}

class Gate {
  readonly root = new Group();
  readonly #left = new Mesh(box(0.35, POST_HEIGHT, 0.35, 0, POST_HEIGHT / 2, 0), new MeshLambertMaterial());
  readonly #right = new Mesh(this.#left.geometry, this.#left.material);
  readonly #banner: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly #arrows: CanvasTexture;
  readonly #flag: CanvasTexture;
  readonly #color: Color;

  constructor(color: Color) {
    this.#color = color;
    this.#left.material.color.copy(color);
    this.#left.material.emissive.copy(color).multiplyScalar(0.45);
    this.#arrows = pattern(drawArrows);
    this.#flag = pattern(drawFlag);
    const banner = new PlaneGeometry(1, BANNER_HEIGHT).translate(0, POST_HEIGHT - BANNER_HEIGHT / 2, 0);
    this.#banner = new Mesh(banner, new MeshBasicMaterial({ side: DoubleSide }));
    this.root.add(this.#left, this.#right, this.#banner);
    this.root.visible = false;
  }

  place(gate: RaceGate | null, finish: boolean): void {
    this.root.visible = gate !== null;
    if (!gate) return;
    this.root.position.set(gate.x, 0, gate.z);
    this.root.rotation.y = headingToYaw(gate.heading);
    this.#left.position.x = -gate.halfWidth;
    this.#right.position.x = gate.halfWidth;
    this.#banner.scale.x = gate.halfWidth * 2;
    const map = finish ? this.#flag : this.#arrows;
    map.repeat.x = Math.round((gate.halfWidth * 2) / PATTERN);
    const { material } = this.#banner;
    if (material.map === map) return;
    material.map = map;
    if (finish) material.color.set(0xffffff);
    else material.color.copy(this.#color);
    material.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.#left.geometry.dispose();
    this.#left.material.dispose();
    this.#banner.geometry.dispose();
    this.#banner.material.dispose();
    this.#arrows.dispose();
    this.#flag.dispose();
  }
}

function pattern(draw: (ctx: CanvasRenderingContext2D, size: number) => void): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Light stripes that take the colour of the gate. */
function drawArrows(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size * 2, size);
  ctx.fillStyle = '#333';
  ctx.beginPath();
  // An arrow that points up, which is ahead from both sides of the banner.
  ctx.moveTo(size, size * 0.18);
  ctx.lineTo(size * 1.45, size * 0.62);
  ctx.lineTo(size * 1.45, size * 0.86);
  ctx.lineTo(size, size * 0.42);
  ctx.lineTo(size * 0.55, size * 0.86);
  ctx.lineTo(size * 0.55, size * 0.62);
  ctx.fill();
}

function drawFlag(ctx: CanvasRenderingContext2D, size: number): void {
  const step = size / 4;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#fff' : '#111';
      ctx.fillRect(x * step, y * step, step, step);
    }
  }
}
