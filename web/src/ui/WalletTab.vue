<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import type { Problem, Server, WalletEntry } from '../account/server';
import { CARS } from '../vehicle/cars';
import { money, problemText } from './texts';

const { server } = defineProps<{ server: Server }>();
const entries = shallowRef<readonly WalletEntry[] | null>(null);
const problem = ref<Problem | null>(null);

const time = new Intl.DateTimeFormat('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function title(entry: WalletEntry): string {
  if (entry.kind === 'taxi') return 'Taksi safari';
  if (entry.kind === 'race') return 'Poyga mukofoti';
  return `${CARS.find((c) => c.id === entry.subject)?.name ?? 'Mashina'} xaridi`;
}

onMounted(async () => {
  const result = await server.wallet();
  if (result.ok) entries.value = result.value;
  else problem.value = result.problem;
});
</script>

<template>
  <p v-if="problem" class="problem" role="alert">{{ problemText(problem) }}</p>
  <p v-else-if="!entries" class="quiet">Yuklanmoqda…</p>
  <p v-else-if="entries.length === 0" class="quiet">Hali pul harakati yo'q. Birinchi pulni taksida yoki poygada ishlab topasiz.</p>
  <table v-else>
    <tbody>
      <tr v-for="entry in entries" :key="entry.id">
        <td class="quiet">{{ time.format(new Date(entry.createdAt)) }}</td>
        <td>{{ title(entry) }}</td>
        <td class="amount" :class="{ income: entry.amount > 0 }">{{ entry.amount > 0 ? '+' : '' }}{{ money(entry.amount) }}</td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
td {
  padding: 9px 12px 9px 0;
  border-bottom: 1px solid var(--line);
  font-size: 14px;
}
.amount {
  padding-right: 0;
  text-align: right;
  white-space: nowrap;
}
.income {
  color: #5eead4;
}
</style>
