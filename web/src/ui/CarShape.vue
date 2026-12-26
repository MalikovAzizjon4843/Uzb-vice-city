<script setup lang="ts">
import { computed } from 'vue';
import type { CarSpec } from '../vehicle/carSpec';

/** Side view of a car, drawn from the numbers that its 3D model is made of. One unit is a metre. */
const { spec, paint } = defineProps<{ spec: CarSpec; paint: number }>();

const LONGEST = 2.6;
const shape = computed(() => {
  const { halfLength: l, floor, nose, shoulder, roof, cabin } = spec.body;
  const [glassFoot, roofFront, roofRear, rearFoot] = cabin;
  const y = (height: number): number => 1.9 - height;
  const points = (list: readonly (readonly [number, number])[]): string => list.map(([x, h]) => `${x},${y(h)}`).join(' ');
  return {
    body: points([[-l, floor], [-l, shoulder - 0.03], [rearFoot, shoulder], [glassFoot, shoulder], [l - 0.1, nose], [l, floor + 0.15], [l - 0.05, floor]]),
    cabin: points([[rearFoot, shoulder], [roofRear, roof], [roofFront, roof], [glassFoot, shoulder]]),
    paint: `#${paint.toString(16).padStart(6, '0')}`,
    wheels: [-spec.halfWheelbase, spec.halfWheelbase],
    wheelY: y(spec.wheelRadius),
  };
});
</script>

<template>
  <svg :viewBox="`${-LONGEST} 0 ${LONGEST * 2} 1.95`" aria-hidden="true">
    <polygon :points="shape.cabin" fill="#1c2a38" :stroke="shape.paint" stroke-width="0.1" stroke-linejoin="round" />
    <polygon :points="shape.body" :fill="shape.paint" :stroke="shape.paint" stroke-width="0.08" stroke-linejoin="round" />
    <g v-for="x in shape.wheels" :key="x">
      <circle :cx="x" :cy="shape.wheelY" :r="spec.wheelRadius + 0.05" fill="#0b1f26" />
      <circle :cx="x" :cy="shape.wheelY" :r="spec.wheelRadius * 0.55" fill="#cbd5e1" />
    </g>
  </svg>
</template>
