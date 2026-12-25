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

export type MapMarker = PlanePoint &
  (
    | { readonly kind: 'person' | 'flag' }
    /** Another car in a race, a dot of its colour. It is not shown on the edge. */
    | { readonly kind: 'racer'; readonly color: string }
  );
