import type { LatLon } from './geo';

/** Checks on hand-written JSON. Each takes the path of the field for its message. */

export class CityConfigError extends Error {
  override readonly name = 'CityConfigError';
}

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** True for a string that is safe to use as a city id, also in a URL or a file path. */
export function isCityId(value: string): boolean {
  return ID.test(value);
}

export function fail(path: string, problem: string): never {
  throw new CityConfigError(`${path} ${problem}`);
}
export function obj(v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'must be an object');
  return v as Record<string, unknown>;
}
export function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'must be an array');
  return v;
}
export function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a number');
  return v;
}
export function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || v.trim() === '') fail(path, 'must be a non-empty string');
  return v;
}
export function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'must be true or false');
  return v;
}
export function idAt(v: unknown, path: string): string {
  const s = str(v, path);
  if (!isCityId(s)) fail(path, 'must contain only lower-case letters, digits and dashes');
  return s;
}
export function latLon(o: Record<string, unknown>, path: string): LatLon {
  const lat = num(o['lat'], `${path}.lat`);
  const lon = num(o['lon'], `${path}.lon`);
  if (Math.abs(lat) > 85) fail(`${path}.lat`, 'is out of range');
  if (Math.abs(lon) > 180) fail(`${path}.lon`, 'is out of range');
  return { lat, lon };
}
export function unique(items: readonly { readonly id: string }[], path: string): void {
  if (new Set(items.map((i) => i.id)).size !== items.length) fail(path, 'has a repeated id');
}
