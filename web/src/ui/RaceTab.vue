<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Account } from '../account/account';
import type { CityConfig } from '../contracts/city';
import { raceTime } from '../race/readout';
import type { RaceSession } from '../race/session';
import { findCar } from '../vehicle/cars';
import { distance, money, raceProblemText } from './texts';

const { race, account, city } = defineProps<{ race: RaceSession; account: Account; city: CityConfig }>();
const emit = defineEmits<{ signIn: [] }>();

const MAX_BOTS = 9;
const { status, lobby, room, results, problem, racing } = race;

/** Of the room to create, and of the own room as its host. */
const raceId = ref(city.races[0]?.id ?? '');
const bots = ref(5);
const open = ref(true);
const code = ref('');
const copied = ref(false);

/** The lobby knows the lengths, a room does not. */
const circuits = shallowRef<readonly { id: string; name: string; laps: number; length?: number }[]>(city.races);
watch(lobby, (now) => now && (circuits.value = now.races), { immediate: true });

const isHost = computed(() => room.value !== null && room.value.you === room.value.host);
const raceName = (id: string): string => city.races.find((r) => r.id === id)?.name ?? id;
const link = computed(() => {
  const url = new URL(location.href);
  url.searchParams.set('city', city.id);
  url.searchParams.set('room', room.value?.code ?? '');
  return url.href;
});

onMounted(race.open);
onBeforeUnmount(race.rest);

watch(
  room,
  (now) => {
    if (!now) return;
    raceId.value = now.raceId;
    bots.value = now.bots;
    open.value = now.open;
  },
  { immediate: true },
);

const settings = (): { raceId: string; bots: number; open: boolean } => ({ raceId: raceId.value, bots: bots.value, open: open.value });
function changed(): void {
  if (isHost.value) race.change(settings());
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(link.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Without https the clipboard is closed. The code is on the screen anyway.
    window.getSelection()?.selectAllChildren(document.querySelector('.room-code')!);
  }
}
</script>

<template>
  <p v-if="city.races.length === 0" class="quiet">Bu shaharda hali poyga trassasi yo'q.</p>

  <p v-else-if="status === 'lost'" class="problem" role="alert">
    Poyga serveri bilan aloqa yo'q.
    <button type="button" class="link" @click="race.open()">Qayta urinish</button>
  </p>

  <section v-else-if="status === 'returning'">
    <p role="status">Aloqa uzildi, xonangizga qayta ulanmoqda…</p>
    <button type="button" @click="race.leave()">Xonani tark etish</button>
  </section>

  <section v-else-if="racing">
    <p>Poyga ketmoqda.</p>
    <button type="button" @click="race.leave()">Poygani tark etish</button>
  </section>

  <template v-else>
    <p v-if="problem" class="problem" role="alert">{{ raceProblemText(problem) }}</p>

    <template v-if="room">
      <section v-if="results">
        <h3>Natijalar</h3>
        <table>
          <tbody>
            <tr v-for="(r, i) in results" :key="r.id" :class="{ me: r.id === room.you }">
              <td>{{ i + 1 }}</td>
              <td>{{ r.name }}<small v-if="r.bot">bot</small></td>
              <td class="quiet car">{{ findCar(r.carId).name }}</td>
              <td class="number">{{ r.millis === null ? 'marraga yetmadi' : raceTime(r.millis) }}</td>
              <td class="number prize">{{ r.prize > 0 ? `+${money(r.prize)}` : '' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!account.signedIn.value" class="quiet">
          Mukofot faqat akkauntga beriladi.
          <button type="button" class="link" @click="emit('signIn')">Kirish</button>
        </p>
      </section>

      <section>
        <h3>Xona <span class="room-code">{{ room.code }}</span></h3>
        <p v-if="room.running" class="quiet">Poyga ketmoqda. Keyingisida qatnasha olasiz.</p>
        <div class="actions">
          <button v-if="isHost" type="button" class="buy" :disabled="room.running" @click="race.begin()">Poygani boshlash</button>
          <button type="button" @click="copy">{{ copied ? 'Nusxa olindi' : 'Taklif havolasini nusxalash' }}</button>
        </div>
        <ul class="racers">
          <li v-for="r in room.racers" :key="r.id" :class="{ me: r.id === room.you }">
            {{ r.name }}<small v-if="r.id === room.host">xona egasi</small><small v-if="room.away.includes(r.id)">aloqa uzildi, joyi saqlanmoqda</small><small>{{ findCar(r.carId).name }}</small>
          </li>
          <li v-if="room.bots > 0" class="quiet">+ {{ Math.min(room.bots, 10 - room.racers.length) }} ta bot</li>
        </ul>
      </section>
    </template>

    <section v-if="!room || isHost">
      <h3 v-if="!room">Yangi poyga</h3>
      <fieldset>
        <legend>Trassa</legend>
        <label v-for="r in circuits" :key="r.id" class="choice">
          <input v-model="raceId" type="radio" name="race" :value="r.id" @change="changed" />
          <span>{{ r.name }}<small>{{ r.length ? `${distance(r.length)}, ` : '' }}{{ r.laps }} davra</small></span>
        </label>
      </fieldset>
      <label class="bots">
        Botlar soni: {{ bots }}
        <input v-model.number="bots" type="range" min="0" :max="MAX_BOTS" @change="changed" />
      </label>
      <label class="check"><input v-model="open" type="checkbox" @change="changed" /> Hamma ko'rsin va qo'shila olsin</label>
      <div class="actions">
        <button v-if="!room" type="button" class="buy" :disabled="!lobby" @click="race.create(settings())">Xona ochish</button>
        <button v-else type="button" @click="race.leave()">Xonadan chiqish</button>
      </div>
    </section>
    <section v-else>
      <p>{{ raceName(room.raceId) }}. Xona egasi poygani boshlashini kuting.</p>
      <button type="button" @click="race.leave()">Xonadan chiqish</button>
    </section>

    <section v-if="!room">
      <h3>Ochiq xonalar</h3>
      <p v-if="!lobby" class="quiet">Ulanmoqda…</p>
      <p v-else-if="lobby.rooms.length === 0" class="quiet">Hozircha ochiq xona yo'q.</p>
      <ul v-else class="rooms">
        <li v-for="r in lobby.rooms" :key="r.code">
          <span>{{ raceName(r.raceId) }}<small>{{ r.host }}, {{ r.players }} o'yinchi</small></span>
          <span v-if="r.running" class="quiet">Poyga ketmoqda</span>
          <button v-else type="button" @click="race.join(r.code)">Qo'shilish</button>
        </li>
      </ul>
      <form @submit.prevent="race.join(code)">
        <label for="room-code">Do'stingiz bergan kod</label>
        <input id="room-code" v-model.trim="code" required minlength="5" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" />
        <button type="submit" :disabled="!lobby">Kirish</button>
      </form>
    </section>
  </template>
</template>

<style scoped>
section {
  display: grid;
  justify-items: start;
  gap: 12px;
}
section + section {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
h3,
p {
  margin: 0;
}
h3 {
  font-size: 17px;
}
.room-code {
  margin-left: 6px;
  color: #facc15;
  font-size: 22px;
  letter-spacing: 3px;
  user-select: all;
}
ul {
  display: grid;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}
small {
  margin-left: 8px;
  color: var(--quiet);
  font-size: 13px;
  font-weight: 400;
}
.me {
  color: #facc15;
  font-weight: 650;
}
.rooms li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.rooms small,
.choice small {
  display: block;
  margin: 0;
}
fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 8px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 6px;
  color: var(--quiet);
  font-size: 13px;
}
.choice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  cursor: pointer;
}
.choice:has(:checked) {
  border-color: #facc15;
}
.choice:has(:focus-visible) {
  outline: 3px solid #facc15;
  outline-offset: 2px;
}
input[type='radio'],
input[type='checkbox'] {
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: #facc15;
}
.bots {
  display: grid;
  gap: 4px;
  width: min(320px, 100%);
}
.bots input {
  height: 32px;
  accent-color: #facc15;
}
.check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
form label {
  width: 100%;
  color: var(--quiet);
  font-size: 13px;
}
form input {
  box-sizing: border-box;
  width: 130px;
  height: 44px;
  padding: 0 12px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 10px;
  background: rgb(255 255 255 / 8%);
  color: inherit;
  /* Below 16 px iPhones zoom the page in. */
  font: 16px system-ui, sans-serif;
  letter-spacing: 2px;
  text-transform: uppercase;
}
table {
  width: 100%;
  border-collapse: collapse;
}
td {
  padding: 7px 10px 7px 0;
  border-bottom: 1px solid var(--line);
}
.number {
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}
.prize {
  color: #5eead4;
}
@media (max-width: 480px) {
  .car {
    display: none;
  }
}
</style>
