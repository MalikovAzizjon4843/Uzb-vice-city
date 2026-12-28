import type { GameContext } from '../contracts/game';
import type { MapMarker, MapOverlay } from '../contracts/hud';
import type { RaceApi, RaceCarPosition, RaceLink, RacePlace, RaceStart } from '../contracts/race';
import type { TaxiApi } from '../contracts/taxi';
import type { TrafficApi } from '../contracts/traffic';
import type { VehicleApi } from '../contracts/vehicle';
import type { WorldApi } from '../contracts/world';
import type { Weather } from '../weather/weather';
import { GateView } from './gateView';
import { RaceHud } from './raceHud';
import { countdown, raceTime } from './readout';
import { Rival, turnBetween } from './rival';
import { RivalView } from './rivalView';
import { Track } from './track';

/** Milliseconds between reports of the car's place. The server passes them on as often. */
const REPORT_EVERY = 66;
/** Colours of the cars in the order of the grid, easy to tell apart on the map. */
const COLORS = ['#e4572e', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#e5e7eb', '#8b5e3c'];
/** Seconds in the wrong direction before the player is told, and the speed from which it counts, m/s. */
const WRONG_WAY_SECONDS = 1.5;
const WRONG_WAY_SPEED = 4;
const LIGHTS_DARKNESS = 0.35;
const LIGHTS_VISIBILITY = 600;

export interface RaceDeps {
  readonly world: WorldApi;
  readonly vehicle: VehicleApi;
  readonly traffic: TrafficApi;
  readonly taxi: TaxiApi;
  readonly map: MapOverlay;
  readonly weather: Weather;
}

/** The race in the game: the grid, the gates, the other cars and the race HUD. */
export function createRace(ctx: GameContext, deps: RaceDeps): RaceApi {
  let running: Running | null = null;
  return {
    get rivals() {
      return running?.rivals ?? [];
    },
    begin(start, link) {
      running?.dispose();
      running = new Running(ctx, deps, start, link);
    },
    positions: (cars) => running?.positions(cars),
    moveBack: (to) => running?.moveBack(to),
    closing: (at) => running?.closing(at),
    setConnected: (connected) => running?.setConnected(connected),
    end() {
      running?.dispose();
      running = null;
    },
    fixedUpdate: () => running?.fixedUpdate(),
    update: (frameDt) => running?.update(frameDt),
    dispose() {
      running?.dispose();
      running = null;
    },
  };
}

interface Entrant {
  readonly name: string;
  readonly color: string;
  /** Null for the player. */
  readonly rival: Rival | null;
  readonly view: RivalView | null;
}

class Running {
  readonly rivals: Rival[] = [];
  readonly #ctx: GameContext;
  readonly #deps: RaceDeps;
  readonly #link: RaceLink;
  readonly #startsAt: number;
  readonly #track: Track;
  readonly #entrants = new Map<number, Entrant>();
  readonly #gates: GateView;
  readonly #hud: RaceHud;
  /** Ids in the order of the race. */
  #order: readonly number[] = [];
  #passed = 0;
  #finishedAt: number | null = null;
  #closesAt: number | null = null;
  #lastReport = 0;
  #wrongFor = 0;
  #placed = false;
  #held = true;
  #over = false;
  #connected = true;

  constructor(ctx: GameContext, deps: RaceDeps, start: RaceStart, link: RaceLink) {
    this.#ctx = ctx;
    this.#deps = deps;
    this.#link = link;
    this.#startsAt = start.startsAt;
    this.#track = new Track(start.route);
    const { world, vehicle, traffic, taxi, map, weather } = deps;
    vehicle.hold(true);
    taxi.setActive(false);
    traffic.setActive(false);
    weather.hold(start.weather);
    world.setTimeOfDay(start.hour);
    map.setRoute(this.#track.outline);

    this.#hud = new RaceHud(ctx.renderer.domElement.parentElement ?? document.body);
    this.#gates = new GateView(ctx.scene);
    start.racers.forEach((racer, slot) => {
      const color = COLORS[slot % COLORS.length]!;
      const at = start.grid[slot]!;
      if (racer.id === link.me) {
        this.#entrants.set(racer.id, { name: racer.name, color, rival: null, view: null });
        void this.#goToGrid(at);
        return;
      }
      const rival = new Rival();
      rival.add({ ...at, id: racer.id, at: start.startsAt, speed: 0, steer: 0, passed: 0, finished: false });
      this.rivals.push(rival);
      this.#entrants.set(racer.id, { name: racer.name, color, rival, view: new RivalView(ctx.scene, deps.world.reflections, racer.carId, racer.name, color) });
    });
    this.#order = start.racers.map((r) => r.id);
    this.#showGates();
  }

  async #goToGrid(at: RacePlace): Promise<void> {
    try {
      await this.#deps.world.loadAround(at.x, at.z);
    } catch (error) {
      // Better a start among missing houses than none.
      console.error(error);
    }
    if (this.#over) return;
    this.#deps.vehicle.reset(at);
    this.#placed = true;
  }

  positions(cars: readonly RaceCarPosition[]): void {
    this.#order = cars.map((c) => c.id);
    for (const car of cars) {
      this.#entrants.get(car.id)?.rival?.add(car);
      if (car.id !== this.#link.me) continue;
      if (car.finished && this.#finishedAt === null) this.#finishedAt = this.#link.now();
      if (car.passed === this.#passed) continue;
      this.#passed = car.passed;
      this.#showGates();
    }
  }

  moveBack(to: RacePlace): void {
    if (this.#placed) this.#deps.vehicle.reset(to);
  }

  closing(at: number): void {
    this.#closesAt = at;
  }

  setConnected(connected: boolean): void {
    this.#connected = connected;
    this.#deps.vehicle.hold(this.#held || !connected);
  }

  fixedUpdate(): void {
    if (!this.#held || !this.#connected || !this.#placed || this.#link.now() < this.#startsAt) return;
    this.#held = false;
    this.#deps.vehicle.hold(false);
  }

  update(frameDt: number): void {
    const { world, vehicle, map } = this.#deps;
    const { state } = vehicle;
    const now = this.#link.now();
    this.#report(now);

    const lights = world.darkness > LIGHTS_DARKNESS || this.#ctx.weather.visibility < LIGHTS_VISIBILITY;
    const markers: MapMarker[] = [];
    const here = new Set(this.#order);
    for (const [id, { rival, view, color }] of this.#entrants) {
      if (!rival || !view) continue;
      if (!here.has(id)) {
        this.#remove(id);
        continue;
      }
      rival.show(now);
      view.update(rival, frameDt, this.#ctx.camera.position, lights);
      markers.push({ kind: 'racer', x: rival.x, z: rival.z, color });
    }
    const gate = this.#gate(1);
    if (gate) markers.push({ kind: 'flag', x: gate.x, z: gate.z });
    map.setMarkers(markers);

    const wrong = Math.abs(turnBetween(state.heading, this.#track.nearest(state.position.x, state.position.z).heading)) > 2;
    this.#wrongFor = wrong && state.speed > WRONG_WAY_SPEED && this.#finishedAt === null ? this.#wrongFor + frameDt : 0;
    this.#showHud(now);
  }

  #remove(id: number): void {
    const { rival, view } = this.#entrants.get(id)!;
    view?.dispose();
    if (rival) this.rivals.splice(this.rivals.indexOf(rival), 1);
    this.#entrants.delete(id);
  }

  #report(now: number): void {
    if (this.#held || !this.#connected || now - this.#lastReport < REPORT_EVERY) return;
    this.#lastReport = now;
    const { position, heading, speed, steerAngle } = this.#deps.vehicle.state;
    this.#link.report({ at: now, x: position.x, z: position.z, heading, speed, steer: steerAngle });
  }

  /** The gate `ahead` of the last passed one, or null after the finish. */
  #gate(ahead: number): RaceStart['route']['gates'][number] | null {
    const number = this.#passed + ahead;
    const { gates } = this.#track.route;
    return number > this.#track.gates ? null : gates[number % gates.length]!;
  }

  #showGates(): void {
    const last = this.#track.gates - this.#passed;
    this.#gates.show(this.#gate(1), last === 1, this.#gate(2), last === 2);
  }

  #showHud(now: number): void {
    const place = this.#order.indexOf(this.#link.me) + 1;
    const finished = this.#finishedAt !== null;
    const left = this.#closesAt === null ? null : Math.max(0, Math.ceil((this.#closesAt - now) / 1000));
    const time = raceTime((this.#finishedAt ?? now) - this.#startsAt);
    let notice = '';
    if (!this.#connected) notice = 'Aloqa uzildi, qayta ulanmoqda…';
    else if (finished) notice = left === null ? 'Marraga yetdingiz!' : `Marraga yetdingiz! Natijalar ko'pi bilan ${left} s ichida`;
    else if (this.#wrongFor > WRONG_WAY_SECONDS) notice = "Noto'g'ri yo'nalish, orqaga buriling";
    else if (left !== null) notice = `Poyga ${left} s dan keyin yopiladi`;
    this.#hud.show({
      big: countdown(this.#startsAt - now, this.#placed),
      place,
      cars: this.#order.length,
      lap: this.#track.lapAfter(this.#passed),
      laps: this.#track.route.laps,
      time,
      notice,
      alarm: !finished || !this.#connected,
    });
    this.#hud.order(
      this.#order.flatMap((id) => {
        const entrant = this.#entrants.get(id);
        return entrant ? [{ name: entrant.name, color: entrant.color, me: id === this.#link.me }] : [];
      }),
    );
  }

  dispose(): void {
    this.#over = true;
    const { vehicle, traffic, taxi, map, weather } = this.#deps;
    for (const { view } of this.#entrants.values()) view?.dispose();
    this.#gates.dispose();
    this.#hud.dispose();
    map.setRoute(null);
    map.setMarkers([]);
    weather.hold(null);
    traffic.setActive(true);
    taxi.setActive(true);
    vehicle.hold(false);
  }
}
