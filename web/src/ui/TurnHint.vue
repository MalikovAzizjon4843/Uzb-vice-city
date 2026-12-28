<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';

const upright = matchMedia('(orientation: portrait)');
const shown = ref(upright.matches);
const refused = ref(false);
const listeners = new AbortController();
upright.addEventListener('change', () => (shown.value = upright.matches), { signal: listeners.signal });
onBeforeUnmount(() => listeners.abort());

/** iPhones have no full screen for pages, and their owners turn the phone by hand. */
const canFill = document.fullscreenEnabled;

async function fill(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Not in TypeScript's list, because only some browsers have it. It works in full screen only.
    await (screen.orientation as ScreenOrientation & { lock?(to: string): Promise<void> }).lock?.('landscape');
  } catch {
    // The hint stays until the phone is turned by hand.
  }
}
</script>

<template>
  <aside v-if="shown && !refused" class="turn-hint" aria-label="Maslahat">
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <rect x="6" y="4" width="17" height="30" rx="3" opacity="0.5" />
      <rect x="14" y="27" width="30" height="17" rx="3" />
      <path d="M29 8a13 13 0 0 1 10 11m0 0 3.5-4M39 19l-4.5-2.5" />
    </svg>
    <p><strong>Telefonni yotiq ushlang</strong>Yo'l kengroq ko'rinadi, tugmalar kattaroq bo'ladi.</p>
    <div>
      <button v-if="canFill" type="button" class="main" @click="fill">Butun ekran</button>
      <button type="button" @click="refused = true">Shunday qolsin</button>
    </div>
  </aside>
</template>

<style scoped>
.turn-hint {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 8;
  display: grid;
  justify-items: center;
  gap: 12px;
  box-sizing: border-box;
  width: min(320px, calc(100vw - 32px));
  padding: 18px;
  border-radius: 18px;
  background: rgb(11 31 38 / 94%);
  font: 15px/1.4 system-ui, sans-serif;
  text-align: center;
  transform: translate(-50%, -60%);
}
svg {
  width: 64px;
  fill: none;
  stroke: #facc15;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2.5;
}
p {
  margin: 0;
}
strong {
  display: block;
  font-size: 17px;
}
div {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
button {
  min-height: 48px;
  padding: 0 16px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 12px;
  background: transparent;
  color: inherit;
  font: 600 15px system-ui, sans-serif;
  touch-action: manipulation;
}
.main {
  border-color: #facc15;
  background: #facc15;
  color: #1f2937;
}
</style>
