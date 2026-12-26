import type { BufferGeometry } from 'three';
import { BufferAttribute } from 'three';
import { buildCar } from '../vehicle/model/buildCar';
import type { Detail } from '../vehicle/model/detail';
import type { CarLook } from '../vehicle/model/look';
import { Part, join } from '../vehicle/model/parts';
import { wheelGeometry } from '../vehicle/model/wheels';

/** A whole car in one geometry. The shader turns its wheels about the axle that `hub` (height, z) names. */
export function trafficCar(look: CarLook, detail: Detail): BufferGeometry {
  const { body } = buildCar(look, detail);
  addHub(body, 0, 0);
  const parts = [body];
  const { radius, halfTrack, halfWheelbase } = look.wheel;
  for (const side of [-1, 1]) {
    for (const z of [-halfWheelbase, halfWheelbase]) {
      const wheel = wheelGeometry(look.wheel, detail);
      if (side < 0) wheel.rotateY(Math.PI);
      wheel.translate(side * halfTrack, radius, z);
      const finish = wheel.getAttribute('finish');
      for (let i = 0; i < finish.count; i++) finish.setZ(i, Part.Wheel);
      addHub(wheel, radius, z);
      parts.push(wheel);
    }
  }
  return join(parts);
}

function addHub(geometry: BufferGeometry, y: number, z: number): void {
  const hub = new Float32Array(geometry.getAttribute('position').count * 2);
  for (let i = 0; i < hub.length; i += 2) hub.set([y, z], i);
  geometry.setAttribute('hub', new BufferAttribute(hub, 2));
}
