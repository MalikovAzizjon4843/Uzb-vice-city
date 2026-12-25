import type { LatLon } from '@game/web/contracts/geo';

export type Tags = Readonly<Record<string, string>>;

export interface OsmNode extends LatLon {
  readonly id: number;
  readonly tags: Tags;
}

export interface OsmWay {
  readonly id: number;
  readonly refs: readonly number[];
  readonly tags: Tags;
}

export interface OsmMember {
  readonly type: 'node' | 'way' | 'relation';
  readonly ref: number;
  readonly role: string;
}

export interface OsmRelation {
  readonly id: number;
  readonly members: readonly OsmMember[];
  readonly tags: Tags;
}

/** The part of a map around a city, with every node of every way present when the source has it. */
export interface OsmData {
  /** ISO 8601 time of the source data. */
  readonly timestamp: string;
  readonly nodes: ReadonlyMap<number, OsmNode>;
  readonly ways: ReadonlyMap<number, OsmWay>;
  readonly relations: ReadonlyMap<number, OsmRelation>;
}

export interface LatLonBox {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}
