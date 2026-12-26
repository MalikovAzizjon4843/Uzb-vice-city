import type { BufferGeometry } from 'three';
import { Cabin, cabinParts } from './cabin';
import type { Detail } from './detail';
import { detailParts } from './details';
import { Hull, hullParts } from './hull';
import { interiorParts } from './interior';
import type { CarLook } from './look';
import { join } from './parts';
import { patchParts, plateParts } from './patches';

export interface CarShape {
  /** Everything that turns with the body, in vehicle space, without wheels. */
  readonly body: BufferGeometry;
  /** Clear windows. Null when the detail has dark ones, which are part of the body. */
  readonly glass: BufferGeometry | null;
}

export function buildCar(look: CarLook, detail: Detail): CarShape {
  const hull = new Hull(look);
  const cabin = new Cabin(hull);
  const { parts, glass } = cabinParts(cabin, detail);
  // Only clear windows show that the body is open under the cabin.
  const isOpen = glass.length > 0;
  parts.push(
    ...hullParts(hull, detail, (x, f) => (isOpen ? 0.03 - cabin.inside(x, f) : 1)),
    ...patchParts(hull, look.patches, detail),
    ...plateParts(hull, detail),
    ...detailParts(hull, cabin, detail),
    ...(isOpen ? interiorParts(cabin) : []),
  );
  return { body: join(parts), glass: isOpen ? join(glass) : null };
}
