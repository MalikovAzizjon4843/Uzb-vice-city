<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { Account } from '../account/account';
import type { Problem, Server } from '../account/server';
import { CARS, enginePowerKw } from '../vehicle/cars';
import type { PaintId } from '../vehicle/paints';
import { PAINTS, ownPaint, paintColor } from '../vehicle/paints';
import CarPreview from './CarPreview.vue';
import CarShape from './CarShape.vue';
import { money, problemText } from './texts';

const { account, server } = defineProps<{ account: Account; server: Server }>();
const emit = defineEmits<{ signIn: [] }>();

const prices = shallowRef<ReadonlyMap<string, number>>(new Map());
const problem = ref<Problem | null>(null);
/** The car whose price was pressed once. Buying takes a second press. */
const asked = ref<string | null>(null);
const busy = ref(false);
/** Colours on trial: of a car that is not bought yet, or on their way to the server. */
const trial = ref<Partial<Record<string, PaintId>>>({});
const showroom = useTemplateRef('showroom');
const shownId = ref(account.profile.value?.currentCar ?? CARS[0].id);

const cars = computed(() => {
  const profile = account.profile.value;
  return CARS.map((car) => {
    const price = prices.value.get(car.id);
    const paint = trial.value[car.id] ?? account.paints.value[car.id];
    return {
      ...car,
      paint: paint ? paintColor(paint) : car.spec.body.paint,
      paintId: paint ?? ownPaint(car.spec.body.paint),
      price,
      horsepower: Math.round(enginePowerKw(car.spec) * 1.36),
      owned: profile ? profile.cars.includes(car.id) : car === CARS[0],
      current: car.id === (profile?.currentCar ?? CARS[0].id),
      missing: profile && price !== undefined ? Math.max(0, price - profile.balance) : 0,
    };
  });
});

const shown = computed(() => cars.value.find((c) => c.id === shownId.value) ?? cars.value[0]!);
const shownCar = computed(() => CARS.find((c) => c.id === shown.value.id) ?? CARS[0]);
// The profile may arrive after the garage is open.
watch(() => account.profile.value?.currentCar, (id) => id && (shownId.value = id));

onMounted(async () => {
  const result = await server.prices();
  if (result.ok) prices.value = result.value;
  else problem.value = result.problem;
});

async function run(action: Promise<Problem | null>): Promise<void> {
  busy.value = true;
  problem.value = await action;
  busy.value = false;
  asked.value = null;
}

function look(carId: string): void {
  shownId.value = carId;
  showroom.value?.scrollIntoView({ block: 'nearest' });
}

let saving: Promise<void> = Promise.resolve();
/** Shows at once and saves in the order of the clicks. The colour of a car on sale is only tried on. */
function choosePaint(carId: string, paint: PaintId, owned: boolean): void {
  trial.value = { ...trial.value, [carId]: paint };
  if (!owned) return;
  saving = saving.then(async () => {
    // A later click has replaced this one.
    if (trial.value[carId] !== paint) return;
    problem.value = await account.paintCar(carId, paint);
    if (trial.value[carId] === paint) trial.value = { ...trial.value, [carId]: undefined };
  });
}

async function buy(carId: string): Promise<void> {
  await run(account.buyCar(carId));
  const paint = trial.value[carId];
  if (paint && account.profile.value?.cars.includes(carId)) choosePaint(carId, paint, true);
}
</script>

<template>
  <p v-if="problem" class="problem" role="alert">{{ problemText(problem) }}</p>
  <section ref="showroom" class="showroom" aria-label="Tanlangan mashina">
    <CarPreview :car="shownCar" :paint="shown.paint" />
    <div class="paints">
      <h3>{{ shown.name }}</h3>
      <div role="radiogroup" aria-label="Rang">
        <button v-for="p in PAINTS" :key="p.id" type="button" role="radio" :aria-checked="p.id === shown.paintId" :aria-label="p.name" :title="p.name"
          :style="{ '--paint': `#${p.color.toString(16).padStart(6, '0')}` }" @click="choosePaint(shown.id, p.id, shown.owned)"></button>
      </div>
      <p>{{ shown.owned ? 'Rang bepul. Aylantirish uchun mashinani suring.' : 'Rang mashinani olganingizda saqlanadi.' }}</p>
    </div>
  </section>
  <ul class="cars">
    <li v-for="car in cars" :key="car.id" :class="{ current: car.current }">
      <button type="button" class="look" :aria-pressed="car.id === shown.id" :aria-label="`${car.name}ni ko'rish`" @click="look(car.id)">
        <CarShape :spec="car.spec" :paint="car.paint" />
      </button>
      <div class="about">
        <h3>{{ car.name }}</h3>
        <dl>
          <div><dt>Eng yuqori tezlik</dt><dd>{{ car.topSpeedKmh }} km/soat</dd></div>
          <div><dt>100 km/soatgacha</dt><dd>{{ String(car.zeroToHundred).replace('.', ',') }} s</dd></div>
          <div><dt>Quvvat</dt><dd>{{ car.horsepower }} o.k.</dd></div>
        </dl>
      </div>
      <div class="action">
        <span v-if="car.current" class="state">Shu mashinadasiz</span>
        <button v-else-if="car.owned" type="button" :disabled="busy" @click="run(account.chooseCar(car.id))">O'tirish</button>
        <template v-else-if="car.price !== undefined">
          <span class="price">{{ money(car.price) }}</span>
          <button v-if="!account.signedIn.value" type="button" @click="emit('signIn')">Kirish kerak</button>
          <span v-else-if="car.missing > 0" class="state">Yana {{ money(car.missing) }} kerak</span>
          <button v-else-if="asked !== car.id" type="button" class="buy" @click="asked = car.id">Sotib olish</button>
          <button v-else type="button" class="buy" :disabled="busy" @click="buy(car.id)">Ha, olaman</button>
        </template>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.showroom {
  margin-bottom: 10px;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 60%, #34465a, #141d29 75%);
}
.paints {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 10px 14px;
  background: rgb(0 0 0 / 28%);
}
.paints h3,
.paints p {
  margin: 0;
}
.paints p {
  color: var(--quiet);
  font-size: 13px;
}
.paints [role='radiogroup'] {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.paints [role='radio'] {
  width: 34px;
  height: 34px;
  min-height: 0;
  padding: 0;
  border: 2px solid rgb(255 255 255 / 35%);
  border-radius: 50%;
  background: var(--paint);
  cursor: pointer;
}
.paints [role='radio'][aria-checked='true'] {
  border-color: #fff;
  outline: 2px solid #facc15;
  outline-offset: 1px;
}
.look {
  padding: 4px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: none;
  cursor: pointer;
}
.look:hover,
.look[aria-pressed='true'] {
  border-color: var(--line);
  background: rgb(255 255 255 / 7%);
}
.cars {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 130px 1fr 150px;
  align-items: center;
  gap: 16px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
li.current {
  border-color: #facc15;
}
h3 {
  margin: 0 0 4px;
  font-size: 17px;
}
dl {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
  margin: 0;
}
dt {
  color: var(--quiet);
  font-size: 12px;
}
dd {
  margin: 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.action {
  display: grid;
  justify-items: end;
  gap: 6px;
  text-align: right;
}
.price {
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.state {
  color: var(--quiet);
  font-size: 13px;
}
.current .state {
  color: #facc15;
}
@media (max-width: 560px) {
  li {
    grid-template-columns: 96px 1fr;
    gap: 8px 12px;
  }
  .action {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .action > :only-child {
    margin-left: auto;
  }
}
</style>
