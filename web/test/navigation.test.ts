import { describe, expect, it } from 'vitest';
import type { LoadedBlock, Road } from '../src/contracts';
import { RoadClass } from '../src/contracts';
import { placeMarker } from '../src/hud/minimap';
import { RoadMap, alongLink, placeOn } from '../src/navigation/roadMap';
import { RouteField } from '../src/navigation/routeField';

const road = (points: number[], startNode: number, endNode: number, over: Partial<Road> = {}): Road => ({
  class: RoadClass.Residential, oneway: false, bridge: false, tunnel: false, roundabout: false, unpaved: false,
  lanes: 2, layer: 0, width: 8, speedLimit: 36, name: '', startNode, endNode, points, ...over,
});
const block = (roads: Road[], bx = 0): LoadedBlock => ({ bx, bz: 0, roads, points: [] });
const mapOf = (...blocks: LoadedBlock[]): RoadMap => {
  const map = new RoadMap();
  map.add(blocks);
  return map;
};

/**
 * A square with 100 m sides, 0 at (100, 100), clockwise 0 1 2 3, and a dead end from 1 to the north.
 * At 36 km/h every side takes 10 s.
 */
const square = (over: Partial<Road>[] = []): Road[] => [
  road([100, 100, 200, 100], 0, 1, over[0]),
  road([200, 100, 200, 200], 1, 2, over[1]),
  road([200, 200, 100, 200], 2, 3, over[2]),
  road([100, 200, 100, 100], 3, 0, over[3]),
  road([200, 100, 200, 20], 1, 4, over[4]),
];

describe('RoadMap', () => {
  it('measures places along a bent road', () => {
    const map = mapOf(block([road([0, 0, 30, 0, 30, 40], 0, 1)]));
    const link = map.links[0]!;
    expect(link.length).toBe(70);
    expect(placeOn(link, 40)).toEqual({ x: 30, z: 10, dx: 0, dz: 1 });
    expect(alongLink(link, 33, 25)).toBe(55);
    expect(link.back!.back).toBe(link);
  });

  it('knows a block again that was unloaded and loaded', () => {
    const map = mapOf(block(square()));
    const again = block(square());
    map.add([again]);
    expect(map.links).toHaveLength(10);
    expect(map.linkOf(again.roads[2]!)).toBe(map.links[4]);
  });

  it('leaves out ways that cars may not use', () => {
    expect(mapOf(block([road([0, 0, 50, 0], 0, 1, { class: RoadClass.Footway })])).links).toEqual([]);
  });
});

describe('RouteField', () => {
  it('finds the shortest way and the next turn', () => {
    const map = mapOf(block(square()));
    const [north, east] = [map.links[0]!, map.links[2]!];
    const field = new RouteField(map, { link: east, along: 60, bothWays: true });
    const route = field.routeFrom(north, 150, 101)!;
    expect(route.points).toEqual([150, 100, 200, 100, 200, 160]);
    expect(route.distance).toBe(110);
    expect(route.turn).toEqual({ kind: 'right', distance: 50 });
  });

  it('announces nothing where a street only bends', () => {
    const map = mapOf(block([road([0, 0, 100, 0], 0, 1), road([100, 0, 100, 100], 1, 2)]));
    const field = new RouteField(map, { link: map.links[2]!, along: 50, bothWays: true });
    expect(field.routeFrom(map.links[0]!, 20, 0)!.turn).toBeNull();
  });

  it('announces the side branch of a fork, but not the main one', () => {
    const fork = [road([0, 200, 100, 200], 0, 1), road([100, 200, 200, 195], 1, 2), road([100, 200, 200, 240], 1, 3)];
    const map = mapOf(block(fork));
    const turnTo = (index: number) =>
      new RouteField(map, { link: map.links[index]!, along: 50, bothWays: true }).routeFrom(map.links[0]!, 40, 200)!.turn;
    expect(turnTo(4)).toEqual({ kind: 'right', distance: 60 });
    expect(turnTo(2)).toBeNull();
  });

  it('obeys one-way streets', () => {
    const map = mapOf(block(square([{ oneway: true }])));
    const top = map.links[0]!;
    // From the east side to the west end of the top street: all the way round.
    const field = new RouteField(map, { link: top, along: 10, bothWays: true });
    expect(field.routeFrom(map.linkOf([...new Set(map.links.map((l) => l.road))][1]!)!, 200, 110)!.distance).toBe(300);
    // A car just past the target has to go round the block as well.
    expect(field.routeFrom(top, 120, 100)!.distance).toBe(390);
  });

  it('comes to a wide street on the right side', () => {
    const map = mapOf(block(square()));
    const top = map.links[0]!;
    const oneSide = new RouteField(map, { link: top.back!, along: 50, bothWays: false });
    const end = oneSide.routeFrom(top, 110, 100, Math.PI / 2)!.points.slice(-4);
    expect(end[2]! - end[0]!).toBeLessThan(0);
  });

  it('turns round at a dead end and prefers the way the car faces', () => {
    const map = mapOf(block(square()));
    const stub = map.links[8]!;
    const field = new RouteField(map, { link: map.links[2]!, along: 50, bothWays: true });
    const facingAway = field.routeFrom(stub, 200, 40, 0)!;
    expect(facingAway.turn!.kind).toBe('back');
    expect(field.routeFrom(stub, 200, 40, Math.PI)!.distance).toBe(110);
  });

  it('joins blocks and says when there is no way', () => {
    const west = block([road([400, 50, 512, 50], 1, 9)]);
    const east = block([road([0, 50, 100, 50], 9, 2), road([300, 300, 400, 300], 7, 8)], 1);
    const map = mapOf(west, east);
    const field = new RouteField(map, { link: map.linkOf(east.roads[0]!)!, along: 40, bothWays: true });
    expect(field.routeFrom(map.linkOf(west.roads[0]!)!, 412, 50)!.distance).toBe(140);
    const island = map.linkOf(east.roads[1]!)!;
    expect(field.reaches(island)).toBe(false);
    expect(field.routeFrom(island, 850, 300)).toBeNull();
  });

  it('stays usable when the map grows', () => {
    const map = mapOf(block(square()));
    const field = new RouteField(map, { link: map.links[2]!, along: 50, bothWays: true });
    const more = block([road([0, 100, 100, 100], 5, 6)], 1);
    map.add([more]);
    expect(field.routeFrom(map.linkOf(more.roads[0]!)!, 550, 100)).toBeNull();
    expect(field.routeFrom(map.links[0]!, 150, 100)!.distance).toBe(100);
  });
});

describe('minimap markers', () => {
  it('turns with the car and keeps far ones on the edge', () => {
    const pose = { x: 0, z: 0, heading: Math.PI / 2, radius: 100 };
    const ahead = placeMarker({ x: 50, z: 0 }, pose);
    expect([ahead.x, ahead.y].map((v) => Math.round(v * 100) / 100 + 0)).toEqual([0, -0.5]);
    const far = placeMarker({ x: 0, z: 900 }, pose);
    expect(far.x).toBeCloseTo(0.87);
    expect(Math.hypot(far.x, far.y)).toBeLessThan(1);
  });
});
