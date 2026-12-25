<script setup lang="ts">
import { ref } from 'vue';
import type { Account } from '../account/account';
import type { Problem } from '../account/server';
import { distance, problemText } from './texts';

const { account } = defineProps<{ account: Account }>();
const emit = defineEmits<{ signedIn: [] }>();

const isNew = ref(true);
const nickname = ref('');
const password = ref('');
const problem = ref<Problem | null>(null);
const busy = ref(false);

async function submit(): Promise<void> {
  busy.value = true;
  problem.value = await (isNew.value ? account.signUp : account.signIn)(nickname.value.trim(), password.value);
  busy.value = false;
  if (problem.value) return;
  password.value = '';
  emit('signedIn');
}

async function leave(): Promise<void> {
  busy.value = true;
  problem.value = await account.signOut();
  busy.value = false;
}
</script>

<template>
  <section v-if="account.profile.value">
    <dl>
      <div><dt>Taxallus</dt><dd>{{ account.profile.value.nickname }}</dd></div>
      <div><dt>Bosib o'tilgan yo'l</dt><dd>{{ distance(account.profile.value.progress.metres) }}</dd></div>
      <div><dt>Taksi safarlari</dt><dd>{{ account.profile.value.progress.rides }} ta</dd></div>
      <div v-if="account.profile.value.progress.rating !== null">
        <dt>Yo'lovchilar bahosi</dt><dd>{{ account.profile.value.progress.rating.toFixed(1).replace('.', ',') }} / 5</dd>
      </div>
      <div><dt>Mashinalar</dt><dd>{{ account.profile.value.cars.length }} ta</dd></div>
    </dl>
    <button type="button" :disabled="busy" @click="leave">Akkauntdan chiqish</button>
  </section>

  <form v-else @submit.prevent="submit">
    <p class="quiet">Akkaunt pulingiz, mashinalaringiz va yo'lingizni saqlaydi. Mehmon bo'lib ishlangan pul akkauntga o'tmaydi.</p>
    <label>
      Taxallus
      <input v-model="nickname" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" title="Lotin harflari, raqam va _ belgisi" />
      <small v-if="isNew">3–20 belgi: lotin harflari, raqam va _</small>
    </label>
    <label>
      Parol
      <input v-model="password" name="password" type="password" :autocomplete="isNew ? 'new-password' : 'current-password'" required :minlength="isNew ? 8 : 1" maxlength="72" />
      <small v-if="isNew">Kamida 8 belgi. Parolni tiklash hozircha yo'q, uni saqlab qo'ying.</small>
    </label>
    <p v-if="problem" class="problem" role="alert">{{ problemText(problem) }}</p>
    <button type="submit" class="buy" :disabled="busy">{{ isNew ? 'Akkaunt ochish' : 'Kirish' }}</button>
    <button type="button" class="link" @click="((isNew = !isNew), (problem = null))">
      {{ isNew ? 'Akkauntim bor' : 'Yangi akkaunt ochish' }}
    </button>
  </form>
  <p v-if="account.profile.value && problem" class="problem" role="alert">{{ problemText(problem) }}</p>
</template>

<style scoped>
form,
section {
  display: grid;
  justify-items: start;
  gap: 14px;
  max-width: 380px;
}
p {
  margin: 0;
}
label {
  display: grid;
  gap: 5px;
  width: 100%;
  font-size: 14px;
}
input {
  box-sizing: border-box;
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 10px;
  background: rgb(255 255 255 / 8%);
  color: inherit;
  /* Below 16 px iPhones zoom the page in. */
  font: 16px system-ui, sans-serif;
}
small {
  color: var(--quiet);
  font-size: 12px;
}
dl {
  display: grid;
  gap: 12px;
  margin: 0;
}
dt {
  color: var(--quiet);
  font-size: 13px;
}
dd {
  margin: 0;
  font-size: 18px;
}
</style>
