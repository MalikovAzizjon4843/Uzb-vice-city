import { LEVEL_HEIGHT } from '@game/web/contracts/units';
import type { Tags } from '../osm/types';

const FOOT = 0.3048;

/** "12", "12.5 m", "12,5" or 40'. Undefined for anything else. */
export function parseMeters(value: string | undefined): number | undefined {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(m|ft|')?\s*$/i.exec(value ?? '');
  if (!match) return undefined;
  const n = Number(match[1]!.replace(',', '.'));
  return match[2] && match[2].toLowerCase() !== 'm' ? n * FOOT : n;
}

export function parseLevels(value: string | undefined): number | undefined {
  const n = parseMeters(value);
  return n === undefined ? undefined : n * LEVEL_HEIGHT;
}

/** km/h, 0 when unknown. */
export function parseSpeed(value: string | undefined): number {
  const match = /^\s*(\d+)\s*(mph)?\s*$/.exec(value ?? '');
  if (!match) return 0;
  const n = Math.round(Number(match[1]) * (match[2] ? 1.609344 : 1));
  return n <= 150 ? n : 0;
}

/** Uzbek first: that is the language of the game. */
export function nameOf(tags: Tags): string {
  return (tags['name:uz'] ?? tags['name'] ?? '').trim();
}

export function isYes(value: string | undefined): boolean {
  return value !== undefined && value !== 'no' && value !== 'false' && value !== '0';
}

/** 32-bit FNV-1a. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
