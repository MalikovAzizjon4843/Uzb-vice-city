<script setup lang="ts">
import type { QualityChoice, QualityName } from '../contracts/quality';

const { choice, current } = defineProps<{
  choice: QualityChoice;
  /** What is drawn now, also when the game chooses by itself. */
  current: QualityName;
}>();
const emit = defineEmits<{ choose: [choice: QualityChoice] }>();

const NAMES: Readonly<Record<QualityName, string>> = { low: 'Past', medium: "O'rta", high: 'Yuqori', ultra: 'Ultra' };
const choices: readonly (readonly [QualityChoice, string, string])[] = [
  ['auto', 'Avto', "O'yin silliq yurishi uchun darajani kadr vaqtiga qarab o'zi tanlaydi."],
  ['low', NAMES.low, 'Soya, daraxt va piyoda kam, rasm biroz xira. Kuchsiz kompyuter va telefon uchun.'],
  ['medium', NAMES.medium, "Soyalar yumshoqroq, daraxt va piyodalar o'rtacha."],
  ['high', NAMES.high, "Hamma narsa to'liq. Alohida videokarta tavsiya qilinadi."],
  ['ultra', NAMES.ultra, "Haqiqiyroq yorug'lik, osmon va akslar. Kuchli videokarta kerak, qo'shimcha fayl yuklanadi."],
];
</script>

<template>
  <fieldset class="graphics">
    <legend>Grafika darajasi</legend>
    <label v-for="[id, name, about] in choices" :key="id" :class="{ chosen: choice === id }">
      <input type="radio" name="quality" :value="id" :checked="choice === id" @change="emit('choose', id)" />
      <span>
        <strong>{{ name }}<template v-if="id === 'auto' && choice === 'auto'">: hozir {{ NAMES[current] }}</template></strong>
        <small>{{ about }}</small>
      </span>
    </label>
  </fieldset>
</template>

<style scoped>
.graphics {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  padding: 0 0 10px;
  color: var(--quiet);
}
label {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 44px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  cursor: pointer;
}
label.chosen {
  border-color: #facc15;
}
input {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: #facc15;
}
strong,
small {
  display: block;
}
small {
  color: var(--quiet);
  font-size: 13px;
}
</style>
