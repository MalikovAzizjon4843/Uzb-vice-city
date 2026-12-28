import type { LatLon } from './geo';
import { arr, fail, idAt, latLon, num, obj, str, unique } from './parse';

/** What the minimap shows for a landmark. */
export const LANDMARK_ICONS = ['dome', 'tower', 'columns', 'clock'] as const;
export type LandmarkIcon = (typeof LANDMARK_ICONS)[number];

/** A famous place with models of its own: one entry of cities/{cityId}/landmarks.json. */
export interface LandmarkConfig extends LatLon {
  readonly id: string;
  readonly name: string;
  readonly icon: LandmarkIcon;
  /** Drawn together and far away together, so they should stand close to each other. */
  readonly parts: readonly LandmarkPart[];
}

/** One model. `lat` and `lon` are the middle of its front. */
export interface LandmarkPart extends LatLon {
  /** A name in web/src/world/landmarks/models. */
  readonly model: string;
  /** Where the front looks, degrees clockwise from north. */
  readonly heading: number;
  /** Buildings of the map whose centre lies inside this outline are not drawn. */
  readonly replaces: readonly LatLon[];
}

/** Validates parsed JSON. Throws CityConfigError with the path of the wrong field. */
export function parseLandmarks(json: unknown): readonly LandmarkConfig[] {
  const landmarks = arr(json, 'landmarks').map((raw, i): LandmarkConfig => {
    const at = `landmarks[${i}]`;
    const l = obj(raw, at);
    const icon = LANDMARK_ICONS.find((known) => known === l['icon']);
    if (!icon) fail(`${at}.icon`, `must be one of ${LANDMARK_ICONS.join(', ')}`);
    const parts = arr(l['parts'], `${at}.parts`).map((p, j) => part(p, `${at}.parts[${j}]`));
    if (parts.length === 0) fail(`${at}.parts`, 'needs at least one model');
    return { id: idAt(l['id'], `${at}.id`), name: str(l['name'], `${at}.name`), icon, parts, ...latLon(l, at) };
  });
  unique(landmarks, 'landmarks');
  return landmarks;
}

function part(raw: unknown, at: string): LandmarkPart {
  const p = obj(raw, at);
  const heading = num(p['heading'], `${at}.heading`);
  if (heading < 0 || heading >= 360) fail(`${at}.heading`, 'must be from 0 to 360');
  const replaces = arr(p['replaces'], `${at}.replaces`).map((c, k) => latLon(obj(c, `${at}.replaces[${k}]`), `${at}.replaces[${k}]`));
  if (replaces.length < 3) fail(`${at}.replaces`, 'needs at least three points');
  return { model: idAt(p['model'], `${at}.model`), heading, replaces, ...latLon(p, at) };
}
