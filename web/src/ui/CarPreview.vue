<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { Car } from '../vehicle/cars';
import type { Showroom } from './showroom';

/** The chosen car in 3D. It turns by itself and follows a drag or the arrow keys. */
const { car, paint } = defineProps<{ car: Car; paint: number }>();
const canvas = useTemplateRef('canvas');
const failed = ref(false);
let showroom: Showroom | null = null;
let gone = false;

onMounted(async () => {
  try {
    const { createShowroom } = await import('./showroom');
    if (gone || !canvas.value) return;
    showroom = createShowroom(canvas.value);
    showroom.show(car, paint);
  } catch (error) {
    console.error(error);
    failed.value = true;
  }
});
watch(() => [car, paint] as const, ([nextCar, nextPaint]) => showroom?.show(nextCar, nextPaint));
onBeforeUnmount(() => {
  gone = true;
  showroom?.dispose();
});
</script>

<template>
  <p v-if="failed" class="failed" role="status">3D ko'rinish ochilmadi.</p>
  <canvas v-else ref="canvas" tabindex="0" role="img" :aria-label="`${car.name}: aylantirish uchun suring`"></canvas>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: 230px;
  cursor: grab;
  touch-action: pan-y;
}
canvas:active {
  cursor: grabbing;
}
.failed {
  color: var(--quiet);
  text-align: center;
}
</style>
