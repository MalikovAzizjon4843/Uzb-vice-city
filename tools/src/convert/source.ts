import type { Projection } from '@game/web/contracts/geo';
import type { OsmData, OsmRelation, OsmWay, Tags } from '../osm/types';
import type { Line, Point, Polygon } from './geometry';
import { fromRings, toUnits } from './geometry';

/** Something drawn as an area in OSM: a closed way or a multipolygon relation. */
export interface MapArea {
  /** Unique and stable, such as "w123". */
  readonly key: string;
  readonly tags: Tags;
  /** More than one when a relation has several outlines. */
  readonly polygons: readonly Polygon[];
}

export interface MapNode {
  readonly id: number;
  readonly tags: Tags;
  readonly at: Point;
}

/** OSM data in world units. */
export class MapSource {
  readonly areas: readonly MapArea[];
  readonly taggedNodes: readonly MapNode[];
  /** In id order, so that a run gives the same result whatever the order of the file. */
  readonly ways: readonly OsmWay[];
  readonly #points = new Map<number, Point>();

  constructor(data: OsmData, projection: Projection) {
    const nodes = [...data.nodes.values()].sort((a, b) => a.id - b.id);
    for (const node of nodes) {
      const { x, z } = projection.toWorld(node);
      this.#points.set(node.id, { x: toUnits(x), y: toUnits(z) });
    }
    this.taggedNodes = nodes
      .filter((n) => Object.keys(n.tags).length > 0)
      .map((n) => ({ id: n.id, tags: n.tags, at: this.#points.get(n.id)! }));
    this.ways = [...data.ways.values()].sort((a, b) => a.id - b.id);

    const closed = this.ways.flatMap((way): MapArea[] => {
      if (!isClosed(way) || Object.keys(way.tags).length === 0) return [];
      const ring = this.line(way.refs);
      return ring ? [{ key: `w${way.id}`, tags: way.tags, polygons: fromRings([ring]) }] : [];
    });
    const relations = [...data.relations.values()].sort((a, b) => a.id - b.id);
    const multi = relations.flatMap((relation): MapArea[] => {
      if (relation.tags['type'] !== 'multipolygon') return [];
      const rings = this.#assemble(relation, data);
      return rings ? [{ key: `r${relation.id}`, tags: relation.tags, polygons: fromRings(rings) }] : [];
    });
    this.areas = [...closed, ...multi].filter((a) => a.polygons.length > 0);
  }

  point(nodeId: number): Point | undefined {
    return this.#points.get(nodeId);
  }

  /** Undefined when a node is missing: half a shape is worse than none. */
  line(refs: readonly number[]): Line | undefined {
    const out: Line = [];
    for (const ref of refs) {
      const p = this.#points.get(ref);
      if (!p) return undefined;
      out.push(p);
    }
    return out;
  }

  /** Joins member ways end to end into closed rings. */
  #assemble(relation: OsmRelation, data: OsmData): Line[] | undefined {
    const open: number[][] = [];
    for (const m of relation.members) {
      if (m.type !== 'way') continue;
      const way = data.ways.get(m.ref);
      if (!way) return undefined;
      open.push([...way.refs]);
    }
    const rings: Line[] = [];
    while (open.length > 0) {
      const ring = open.pop()!;
      while (ring[0] !== ring.at(-1)) {
        const end = ring.at(-1);
        const i = open.findIndex((w) => w[0] === end || w.at(-1) === end);
        if (i < 0) return undefined;
        const next = open.splice(i, 1)[0]!;
        if (next[0] !== end) next.reverse();
        ring.push(...next.slice(1));
      }
      const line = this.line(ring);
      if (!line) return undefined;
      rings.push(line);
    }
    return rings;
  }
}

export function isClosed(way: OsmWay): boolean {
  return way.refs.length > 3 && way.refs[0] === way.refs.at(-1);
}
