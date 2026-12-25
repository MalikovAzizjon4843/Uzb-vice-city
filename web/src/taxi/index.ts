import type { GameContext } from '../contracts/game';
import type { MapOverlay } from '../contracts/hud';
import type { TaxiApi, TaxiLedger } from '../contracts/taxi';
import type { VehicleState } from '../contracts/vehicle';
import type { WorldApi } from '../contracts/world';
import { RoadMap } from '../navigation/roadMap';
import type { Route } from '../navigation/routeField';
import { rateFor } from './fare';
import type { Action } from './panelText';
import { NOTHING, panelText } from './panelText';
import { createTaxiPanel } from './panel';
import { Shift } from './shift';
import { TaxiView } from './taxiView';

const ROAD_SEARCH = 60;
/** Seconds to confirm that a passenger should get out before the end. */
const CONFIRM_SECONDS = 4;

export interface TaxiDeps {
  readonly world: WorldApi;
  readonly target: VehicleState;
  readonly map: MapOverlay;
  readonly ledger: TaxiLedger;
}

/** Taxi work: orders, the way to them, the passenger, money and stars. */
export function createTaxi(ctx: GameContext, { world, target, map: overlay, ledger }: TaxiDeps): TaxiApi {
  const { weather } = ctx;
  const map = new RoadMap();
  const learn = (): void => map.add(world.loadedBlocks.values());
  const unsubscribe = world.onBlocksChanged(learn);
  learn();

  const shift = new Shift({
    cityId: ctx.city.id,
    map,
    ledger,
    car: target,
    random: Math.random,
    locate(x, z) {
      const hit = world.nearestRoad(x, z, ROAD_SEARCH);
      const link = hit && map.linkOf(hit.road);
      return link && { link, speedLimit: hit.road.speedLimit };
    },
    rate: () => rateFor({ hours: world.timeOfDay, badWeather: weather.kind !== 'clear' && weather.kind !== 'cloudy' }),
  });

  let active = true;
  let confirmFor = 0;
  const act = (action: Action): void => {
    const mustConfirm = action === 'cancel' && shift.phase.kind === 'ride' && confirmFor <= 0;
    confirmFor = mustConfirm ? CONFIRM_SECONDS : 0;
    if (mustConfirm) return;
    if (action === 'start') shift.start();
    else if (action === 'end') shift.end();
    else if (action === 'accept') shift.accept();
    else shift.cancel();
  };
  const panel = createTaxiPanel(ctx.renderer.domElement.parentElement ?? document.body, act);
  const view = new TaxiView(ctx.scene);

  let shownRoute: Route | null = null;
  let shownStop = shift.stop;
  /** Simulated since the last frame. The car's state changes once per frame, after all of its steps. */
  let pending = 0;

  return {
    get onDuty() {
      return shift.phase.kind !== 'off';
    },
    setOnDuty(on) {
      if (on && active) shift.start();
      else shift.end();
    },
    setActive(next) {
      if (active === next) return;
      active = next;
      if (active) return;
      shift.drop();
      overlay.setRoute(null);
      overlay.setMarkers([]);
      shownRoute = shownStop = null;
      view.update(0, shift.phase, target);
      panel.show(NOTHING);
    },
    fixedUpdate(dt) {
      pending += dt;
    },
    update(frameDt) {
      const dt = pending;
      pending = 0;
      if (!active) return;
      confirmFor = shift.phase.kind === 'ride' ? Math.max(0, confirmFor - frameDt) : 0;
      if (dt > 0) shift.update(dt);
      const { phase, route, stop } = shift;
      if (route !== shownRoute) overlay.setRoute(route?.points ?? null);
      if (stop !== shownStop) overlay.setMarkers(stop ? [{ x: stop.x, z: stop.z, kind: phase.kind === 'ride' ? 'flag' : 'person' }] : []);
      shownRoute = route;
      shownStop = stop;
      view.update(dt, phase, target);
      panel.show(panelText({ phase, route, distanceToStop: shift.distanceToStop, account: ledger.account, confirming: confirmFor > 0 }));
    },
    dispose() {
      unsubscribe();
      overlay.setRoute(null);
      overlay.setMarkers([]);
      panel.dispose();
      view.dispose();
    },
  };
}
