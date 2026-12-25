import { PbfFile } from './pbfFile';
import type { LatLonBox, OsmData, OsmNode, OsmRelation, OsmWay } from './types';

const AREA_RELATIONS = new Set(['multipolygon', 'building']);

/**
 * Reads everything that touches `box`. Ways are complete: nodes outside the box come too, so a road or a
 * lake that crosses the edge keeps its shape. An area that surrounds the box without a node in it is missed.
 */
export async function extractBox(path: string, box: LatLonBox): Promise<OsmData> {
  const file = await PbfFile.open(path);
  try {
    const nodes = new Map<number, OsmNode>();
    const ways = new Map<number, OsmWay>();
    const relations = new Map<number, OsmRelation>();

    // Files are sorted by type, so all nodes are known before the first way, and ways before relations.
    await file.read({
      node(id, lat, lon, tags) {
        if (lat < box.south || lat > box.north || lon < box.west || lon > box.east) return;
        nodes.set(id, { id, lat, lon, tags: tags() });
      },
      way(id, getRefs, tags) {
        const refs = getRefs();
        if (refs.some((ref) => nodes.has(ref))) ways.set(id, { id, refs, tags: tags() });
      },
      relation(id, getMembers, getTags) {
        const tags = getTags();
        if (!AREA_RELATIONS.has(tags['type'] ?? '')) return;
        const members = getMembers();
        if (members.some((m) => m.type === 'way' && ways.has(m.ref)))
          relations.set(id, { id, members, tags });
      },
    });

    const missingWays = new Set<number>();
    for (const relation of relations.values()) {
      for (const m of relation.members) if (m.type === 'way' && !ways.has(m.ref)) missingWays.add(m.ref);
    }
    if (missingWays.size > 0) {
      await file.read({
        way(id, refs, tags) {
          if (missingWays.has(id)) ways.set(id, { id, refs: refs(), tags: tags() });
        },
      });
    }

    const missingNodes = new Set<number>();
    for (const way of ways.values()) for (const ref of way.refs) if (!nodes.has(ref)) missingNodes.add(ref);
    if (missingNodes.size > 0) {
      await file.read({
        node(id, lat, lon, tags) {
          if (missingNodes.has(id)) nodes.set(id, { id, lat, lon, tags: tags() });
        },
      });
    }
    return { timestamp: file.timestamp, nodes, ways, relations };
  } finally {
    await file.close();
  }
}
