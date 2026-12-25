import type { GameSystem } from './game';
import type { FlatPoints, PlanePoint } from './geo';

/** Owned by web/src/hud. */
export interface HudApi extends GameSystem {
  readonly map: MapOverlay;
}

/** What other modules draw on the minimap. One module at a time uses it. */
export interface MapOverlay {
  /** A line in world metres, or null for none. */
  setRoute(points: FlatPoints | null): void;
  /** A marker outside the visible part sits on the edge of the map. */
  setMarkers(markers: readonly MapMarker[]): void;
}

export interface MapMarker extends PlanePoint {
  readonly kind: 'person' | 'flag';
}
