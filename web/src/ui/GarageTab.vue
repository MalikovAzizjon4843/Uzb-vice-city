<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import type { Account } from '../account/account';
import type { Problem, Server } from '../account/server';
import { CARS, enginePowerKw } from '../vehicle/cars';
import CarShape from './CarShape.vue';
import { money, problemText } from './texts';

const { account, server } = defineProps<{ account: Account; server: Server }>();
const emit = defineEmits<{ signIn: [] }>();

const prices = shallowRef<ReadonlyMap<string, number>>(new Map());
const problem = ref<Problem | null>(null);
/** The car whose price was pressed once. Buying takes a second press. */
const asked = ref<string | null>(null);
const busy = ref(false);

const cars = computed(() => {
  const profile = account.profile.value;
  return CARS.map((car) => {
    const price = prices.value.get(car.id);
    return {
      ...car,
      price,
      horsepower: Math.round(enginePowerKw(car.spec) * 1.36),
      owned: profile ? profile.cars.includes(car.id) : car === CARS[0],
      current: car.id === (profile?.currentCar ?? CARS[0].id),
      missing: profile && price !== undefined ? Math.max(0, price - profile.balance) : 0,
    };
  });
});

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
</script>

<template>
  <p v-if="problem" class="problem" role="alert">{{ problemText(problem) }}</p>
  <ul class="cars">
    <li v-for="car in cars" :key="car.id" :class="{ current: car.current }">
      <CarShape :spec="car.spec" />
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
          <button v-else type="button" class="buy" :disabled="busy" @click="run(account.buyCar(car.id))">Ha, olaman</button>
        </template>
      </div>
    </li>
  </ul>
</template>

<style scoped>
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
