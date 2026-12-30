import type { GameContext } from '../contracts/game';
import type { HudApi } from '../contracts/hud';
import type { VehicleState } from '../contracts/vehicle';
import type { WorldApi } from '../contracts/world';
import './hud.css';
import { Minimap } from './minimap';
import { clockLabel, gearLabel, isSpeeding, minimapRadius, toKmh } from './readout';

/** Seconds between searches for the road under the car. */
const ROAD_INTERVAL = 0.25;
const ROAD_SEARCH = 25;
/** The car is on a road when it is this close to the carriageway, metres. */
const ROADSIDE = 3;
/** How fast the minimap zoom follows the speed, per second. */
const ZOOM_RATE = 1.5;
/** Seconds between two pictures of the minimap: 60 a second at most, even on a faster screen. A bit less, for uneven frames. */
const MAP_INTERVAL = 1 / 66;

/** Speed, gear, clock, street and minimap. Plain DOM, because it changes every frame. */
export function createHud(
  ctx: GameContext,
  { world, target }: { readonly world: WorldApi; readonly target: VehicleState },
): HudApi {
  const host = ctx.renderer.domElement.parentElement ?? document.body;
  const listeners = new AbortController();
  const root = element('div', 'hud');
  const useTouchLayout = (): void => root.classList.add('hud-touch');
  if (matchMedia('(pointer: coarse)').matches) useTouchLayout();
  // The driving buttons appear at the first touch as well and take the bottom corners.
  window.addEventListener('touchstart', useTouchLayout, { signal: listeners.signal, passive: true, once: true });

  const minimap = new Minimap(world.loadedBlocks, ctx.city.bounds, world.landmarks);
  const clock = element('span', 'hud-clock');
  const street = element('span', 'hud-street');
  const place = element('div', 'hud-place');
  place.append(clock, street);
  const navigation = element('div', 'hud-navigation');
  navigation.append(minimap.canvas, place);

  const limit = element('span', 'hud-limit');
  const speed = new RollingNumber(3);
  const unit = element('span', 'hud-unit');
  unit.textContent = 'km/soat';
  const gear = element('span', 'hud-gear');
  const drive = element('div', 'hud-drive');
  drive.append(limit, speed.root, unit, gear);
  root.append(navigation, drive);
  host.append(root);

  let radius = minimapRadius(0);
  let speedLimit = 0;
  let untilRoad = 0;
  let untilMap = 0;

  const readRoad = (): void => {
    const hit = world.nearestRoad(target.position.x, target.position.z, ROAD_SEARCH);
    const road = hit && hit.distance <= hit.road.width / 2 + ROADSIDE ? hit.road : null;
    speedLimit = road?.speedLimit ?? 0;
    setText(street, road?.name ?? '');
    setText(limit, speedLimit > 0 ? String(speedLimit) : '');
  };

  return {
    map: minimap,
    update(frameDt) {
      untilRoad -= frameDt;
      if (untilRoad <= 0) {
        untilRoad = ROAD_INTERVAL;
        readRoad();
      }
      const kmh = toKmh(target.speed);
      speed.show(kmh);
      setText(gear, gearLabel(target.gear));
      setText(clock, clockLabel(world.timeOfDay));
      drive.classList.toggle('speeding', isSpeeding(kmh, speedLimit));

      radius += (minimapRadius(target.speed) - radius) * (1 - Math.exp(-ZOOM_RATE * frameDt));
      untilMap -= frameDt;
      if (untilMap > 0) return;
      untilMap = Math.max(0, untilMap + MAP_INTERVAL);
      minimap.draw({ x: target.position.x, z: target.position.z, heading: target.heading, radius });
    },
    dispose() {
      listeners.abort();
      minimap.dispose();
      root.remove();
    },
  };
}

function element(tag: string, className: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

/**
 * A number that changes many times a second. Its digits are painted once, on strips that only move, because after new text the
 * browser paints on the graphics card, and the 3D picture waits for that up to 20 ms.
 */
class RollingNumber {
  readonly root = element('span', 'hud-speed');
  readonly #strips: HTMLElement[];
  readonly #shown: number[];

  constructor(places: number) {
    this.#shown = new Array<number>(places).fill(-1);
    this.#strips = this.#shown.map(() => {
      const strip = element('span', 'hud-digits');
      // The empty line on top is for a place without a digit.
      strip.textContent = '\u00a0\n0\n1\n2\n3\n4\n5\n6\n7\n8\n9';
      return strip;
    });
    this.root.append(...this.#strips);
  }

  show(value: number): void {
    const text = String(Math.min(value, 10 ** this.#strips.length - 1)).padStart(this.#strips.length);
    this.#strips.forEach((strip, i) => {
      const line = text[i] === ' ' ? 0 : Number(text[i]) + 1;
      if (this.#shown[i] === line) return;
      this.#shown[i] = line;
      strip.style.transform = `translateY(${-line}em)`;
    });
  }
}

/** Writing the same text again would still make the browser lay the page out. */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
