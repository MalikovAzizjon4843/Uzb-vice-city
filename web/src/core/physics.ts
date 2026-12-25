import type { World } from '@dimforge/rapier3d-compat';
import type { CityBounds } from '../contracts/city';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { FIXED_DT, GRAVITY } from '../contracts/units';

const GROUND_MARGIN = 512;
const WALL_HEIGHT = 20;
const WALL_THICKNESS = 2;

export async function loadRapier(): Promise<Rapier> {
  const rapier = await import('@dimforge/rapier3d-compat');
  await rapier.init();
  return rapier;
}

/** Physics world with what every city shares: flat ground at y = 0 and walls on the city border. */
export function createPhysicsWorld(rapier: Rapier, bounds: CityBounds): World {
  const world = new rapier.World({ x: 0, y: GRAVITY, z: 0 });
  world.timestep = FIXED_DT;

  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const groups = collisionGroups(CollisionGroup.Ground, 0xffff);

  world.createCollider(
    rapier.ColliderDesc.cuboid(width / 2 + GROUND_MARGIN, 0.5, depth / 2 + GROUND_MARGIN)
      .setTranslation(cx, -0.5, cz)
      .setCollisionGroups(groups),
  );

  const wall = (x: number, z: number, hx: number, hz: number): void => {
    world.createCollider(
      rapier.ColliderDesc.cuboid(hx, WALL_HEIGHT / 2, hz)
        .setTranslation(x, WALL_HEIGHT / 2, z)
        .setCollisionGroups(collisionGroups(CollisionGroup.Building, 0xffff)),
    );
  };
  const t = WALL_THICKNESS / 2;
  wall(cx, bounds.minZ - t, width / 2, t);
  wall(cx, bounds.maxZ + t, width / 2, t);
  wall(bounds.minX - t, cz, t, depth / 2);
  wall(bounds.maxX + t, cz, t, depth / 2);
  return world;
}
