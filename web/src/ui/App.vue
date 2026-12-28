<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { createAccount } from '../account/account';
import { startPlayReport } from '../account/playReport';
import { createServer } from '../account/server';
import { createTaxiLedger } from '../account/taxiLedger';
import { brand } from '../config/brand';
import { selectCity } from '../config/cities';
import type { QualityChoice, QualityName } from '../contracts/quality';
import { isWeatherKind } from '../contracts/weather';
import type { FrameProbe, Game } from '../core/createGame';
import type { RaceSession } from '../race/session';
import { createRaceSession } from '../race/session';
import { createLocalLedger } from '../taxi/localLedger';
import { CARS } from '../vehicle/cars';
import GameMenu from './GameMenu.vue';
import { createPause } from './pause';
import TurnHint from './TurnHint.vue';

const query = new URLSearchParams(location.search);
const city = selectCity(query.get('city'));
const stage = useTemplateRef('stage');
const status = ref<'loading' | 'ready' | 'failed'>(city ? 'loading' : 'failed');

const server = createServer();
const account = createAccount(server);
const ledger = createTaxiLedger(server, account, createLocalLedger());
const drivenCar = (): string => account.profile.value?.currentCar ?? CARS[0].id;
const drivenPaint = (): string | undefined => account.paints.value[drivenCar()];

const race = shallowRef<RaceSession | null>(null);
const quality = ref<QualityChoice>('auto');
const level = ref<QualityName>('medium');

let game: Game | null = null;
const phone = matchMedia('(pointer: coarse)').matches;
const pause = createPause({ phone, racing: () => race.value?.racing.value ?? false, setPaused: (paused) => game?.setPaused(paused) });
const { waiting } = pause;
const sight = new AbortController();
document.addEventListener(
  'visibilitychange',
  () => {
    if (status.value === 'ready') pause.hidden(document.hidden);
    if (!document.hidden) race.value?.wake();
  },
  { signal: sight.signal },
);
// Another player's click starts the race for everybody in the room.
watch(
  () => race.value?.racing.value,
  (racing) => {
    if (racing && !document.hidden) pause.resume();
  },
);
let stopReport: (() => void) | null = null;
let probe: FrameProbe | null = null;
let gone = false;

onMounted(async () => {
  // The game does not wait for the server: the player's own car arrives when the answer does.
  void account.refresh();
  if (!city || !stage.value) return;
  try {
    if (query.get('debug') === '1') {
      const { createDebugPanel } = await import('../debug/debugPanel');
      probe = createDebugPanel(stage.value);
    }
    const { createGame } = await import('../core/createGame');
    const weather = query.get('weather');
    const time = Number.parseFloat(query.get('time') ?? '');
    const created = await createGame(stage.value, city, { probe, weather: isWeatherKind(weather) ? weather : null, time: Number.isFinite(time) ? time : null, ledger, qualityChanged: (name) => (level.value = name) });
    if (gone) return created.dispose();
    game = created;
    quality.value = game.quality.choice;
    level.value = game.quality.settings.name;
    game.setCar(drivenCar(), drivenPaint());
    stopReport = startPlayReport(server, account, city.id, () => created.metresDriven());
    race.value = createRaceSession({ cityId: city.id, game: created.race });
    status.value = 'ready';
    if (document.hidden) pause.hidden(true);
  } catch (error) {
    console.error(error);
    status.value = 'failed';
  }
});

watch([drivenCar, drivenPaint], ([carId, paint], [before]) => {
  game?.setCar(carId, paint);
  if (carId !== before) race.value?.carChanged();
});
function chooseQuality(choice: QualityChoice): void {
  quality.value = choice;
  if (game) game.quality.choice = choice;
}
watch(
  () => account.profile.value?.nickname,
  () => race.value?.reopen(),
);

onBeforeUnmount(() => {
  gone = true;
  sight.abort();
  stopReport?.();
  race.value?.dispose();
  game?.dispose();
  probe?.dispose();
});
</script>

<template>
  <div ref="stage" class="stage"></div>

  <div v-if="status !== 'ready'" class="cover" role="status">
    <div class="logo" v-html="brand.logoSvg"></div>
    <h1>{{ brand.name }}</h1>
    <p v-if="status === 'loading'">{{ city?.name }} yuklanmoqda…</p>
    <p v-else-if="!city">Bunday shahar topilmadi.</p>
    <p v-else>O'yin ochilmadi. Sahifani yangilab ko'ring.</p>
  </div>

  <TurnHint v-if="phone && status === 'ready' && !waiting" />
  <button v-if="waiting" type="button" class="cover pause" @click="pause.resume">
    <strong>Pauza</strong>
    <span>Davom etish uchun ekranga bosing</span>
  </button>

  <GameMenu v-if="city && race && status === 'ready'" :city="city" :race="race" :invitation="query.get('room')" :account="account" :server="server" :quality="quality" :level="level" @quality="chooseQuality" />

  <a class="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
    © OpenStreetMap contributors
  </a>
</template>

<style>
html,
body,
#app {
  height: 100%;
  margin: 0;
}
body {
  overflow: hidden;
  /* A pull from the top would load the page again, and a long press would select text. */
  overscroll-behavior: none;
  -webkit-tap-highlight-color: transparent;
  background: #0b1220;
  color: #f9fafb;
  font-family: system-ui, sans-serif;
}
.stage {
  position: fixed;
  inset: 0;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.stage canvas {
  display: block;
}
.cover {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  background: #0b1220;
  text-align: center;
}
.cover h1,
.cover p {
  margin: 0;
}
.pause {
  width: 100%;
  border: 0;
  background: rgb(11 18 32 / 80%);
  color: inherit;
  font: 18px system-ui, sans-serif;
  touch-action: manipulation;
}
.pause strong {
  font-size: 40px;
}
.logo {
  width: 72px;
}
.credit {
  position: fixed;
  right: 0;
  bottom: 0;
  z-index: 30;
  padding: 2px 8px;
  background: rgb(255 255 255 / 80%);
  color: #1f2937;
  font-size: 12px;
  text-decoration: none;
}
.credit:hover {
  text-decoration: underline;
}
</style>
