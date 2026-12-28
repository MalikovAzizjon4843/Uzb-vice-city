<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { Account } from '../account/account';
import type { Server } from '../account/server';
import type { CityConfig } from '../contracts/city';
import type { QualityChoice, QualityName } from '../contracts/quality';
import type { RaceSession } from '../race/session';
import AccountTab from './AccountTab.vue';
import CityTab from './CityTab.vue';
import GarageTab from './GarageTab.vue';
import GraphicsTab from './GraphicsTab.vue';
import RaceTab from './RaceTab.vue';
import { money, problemText } from './texts';
import WalletTab from './WalletTab.vue';

const { account, server, city, race, invitation, quality, level } = defineProps<{
  account: Account;
  server: Server;
  city: CityConfig;
  race: RaceSession;
  /** The code of a room from the link that opened the game. */
  invitation: string | null;
  quality: QualityChoice;
  /** The level that is drawn now. */
  level: QualityName;
}>();
const emit = defineEmits<{ quality: [choice: QualityChoice] }>();

type Tab = 'garage' | 'race' | 'city' | 'graphics' | 'wallet' | 'account';
const dialog = useTemplateRef('dialog');
const open = ref(false);
const tab = ref<Tab>('garage');
const tabs = computed((): readonly (readonly [Tab, string])[] => [
  ['garage', 'Garaj'],
  ['race', 'Poyga'],
  ['city', 'Shahar'],
  ['graphics', 'Grafika'],
  ...(account.signedIn.value ? ([['wallet', 'Hamyon']] as const) : []),
  ['account', account.signedIn.value ? 'Akkaunt' : 'Kirish'],
]);
const shown = computed((): Tab => (tab.value === 'wallet' && !account.signedIn.value ? 'account' : tab.value));

async function show(): Promise<void> {
  open.value = true;
  await nextTick();
  dialog.value?.showModal();
  // Rides and distance change while the menu is closed.
  void account.refresh();
}

function closed(): void {
  open.value = false;
  // The browser gives the focus back to the menu button. The space bar would press it instead of the handbrake.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

async function showRace(): Promise<void> {
  tab.value = 'race';
  if (!open.value) await show();
}
// The menu makes way for the race and comes back with the results.
watch(race.racing, (racing) => {
  if (racing) dialog.value?.close();
  else void showRace();
});
watch(race.results, (results) => {
  if (results?.some((r) => r.prize > 0)) void account.refresh();
});

const listeners = new AbortController();
onMounted(() => {
  // A phone may throw a page away in the background and load it again.
  if (race.restore()) void showRace();
  else if (invitation) {
    race.join(invitation);
    void showRace();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'Escape' || open.value || e.repeat) return;
      // The same key press would close the dialog again.
      e.preventDefault();
      void show();
    },
    { signal: listeners.signal },
  );
});
onBeforeUnmount(() => listeners.abort());
</script>

<template>
  <button type="button" class="menu-button" title="Menyu (Esc)" aria-label="Menyu" @click="show">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 5l9 6v9H3zM7 20v-6h10v6M7 17h10" /></svg>
  </button>

  <!-- Keys pressed here must not drive the car. Key releases still pass, or a held pedal would stick. -->
  <dialog v-if="open" ref="dialog" aria-label="Menyu" @close="closed" @keydown.stop @click.self="dialog?.close()">
    <div class="panel">
      <header>
        <strong v-if="account.profile.value">{{ account.profile.value.nickname }}</strong>
        <strong v-else>Mehmon</strong>
        <span v-if="account.profile.value" class="balance">{{ money(account.profile.value.balance) }}</span>
        <button type="button" class="close" aria-label="Yopish" @click="dialog?.close()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <nav>
        <button v-for="[id, label] in tabs" :key="id" type="button" :aria-current="shown === id ? 'page' : undefined" @click="tab = id">
          {{ label }}
        </button>
      </nav>
      <div class="content">
        <p v-if="account.status.value === 'offline' && (shown === 'wallet' || shown === 'account')" class="problem" role="status">
          {{ problemText('offline') }}
          <button type="button" class="link" @click="account.refresh()">Qayta urinish</button>
        </p>
        <GarageTab v-if="shown === 'garage'" :account="account" :server="server" @sign-in="tab = 'account'" />
        <RaceTab v-else-if="shown === 'race'" :race="race" :account="account" :city="city" @sign-in="tab = 'account'" />
        <CityTab v-else-if="shown === 'city'" :city="city" />
        <GraphicsTab v-else-if="shown === 'graphics'" :choice="quality" :current="level" @choose="emit('quality', $event)" />
        <WalletTab v-else-if="shown === 'wallet'" :server="server" />
        <AccountTab v-else :account="account" @signed-in="tab = 'garage'" />
      </div>
    </div>
  </dialog>
</template>

<style>
.menu-button {
  position: fixed;
  /* Left of the sound button, on phones and with a mouse. */
  top: calc(64px + env(safe-area-inset-top));
  right: calc(72px + env(safe-area-inset-right));
  z-index: 6;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 2px solid rgb(255 255 255 / 55%);
  border-radius: 14px;
  background: rgb(11 18 32 / 45%);
  color: #f9fafb;
  cursor: pointer;
  touch-action: manipulation;
}
@media (hover: hover) and (pointer: fine) {
  .menu-button {
    top: calc(16px + env(safe-area-inset-top));
  }
}
@media (hover: none) and (orientation: portrait) {
  .menu-button {
    /* Narrow screens have no room beside the sound button, and the street name is under it. */
    top: calc(168px + env(safe-area-inset-top));
    right: calc(16px + env(safe-area-inset-right));
  }
}
.menu-button svg,
dialog .close svg {
  width: 26px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2;
}
dialog {
  --line: rgb(255 255 255 / 16%);
  --quiet: #b6c2c9;
  box-sizing: border-box;
  width: min(720px, calc(100vw - 24px));
  /* Leaves the map credit at the bottom in view. */
  max-height: min(640px, calc(100dvh - 52px));
  padding: 0;
  overflow: auto;
  border: 0;
  border-radius: 18px;
  background: #0b1f26;
  color: #f9fafb;
  font: 15px/1.4 system-ui, sans-serif;
}
dialog::backdrop {
  background: rgb(5 12 16 / 55%);
}
dialog .panel {
  display: grid;
  /* Otherwise wide content stretches the panel past the screen. */
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  padding: 16px 20px 20px;
}
dialog header {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 18px;
}
dialog .balance {
  color: #facc15;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
dialog button {
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid rgb(255 255 255 / 40%);
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font: 600 14px system-ui, sans-serif;
  cursor: pointer;
}
dialog button:disabled {
  opacity: 0.55;
  cursor: default;
}
dialog button.buy {
  border-color: #facc15;
  background: #facc15;
  color: #1f2937;
}
dialog button.link {
  padding: 0;
  border: 0;
  text-decoration: underline;
}
dialog button.close {
  display: grid;
  place-items: center;
  width: 44px;
  margin-left: auto;
  padding: 0;
  border: 0;
}
dialog nav {
  display: flex;
  gap: 4px;
  /* Six names are wider than a phone. */
  flex-wrap: wrap;
  border-bottom: 1px solid var(--line);
}
dialog nav button {
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  color: var(--quiet);
}
dialog nav button[aria-current] {
  border-color: #facc15;
  color: #f9fafb;
}
dialog button:focus-visible,
dialog input:focus-visible,
.menu-button:focus-visible {
  outline: 3px solid #facc15;
  outline-offset: 2px;
}
dialog .problem {
  margin: 0 0 10px;
  color: #fca5a5;
}
dialog .quiet {
  color: var(--quiet);
}
</style>
