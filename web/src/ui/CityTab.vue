<script setup lang="ts">
import { cityUrl, visibleCities } from '../config/cities';
import type { CityConfig } from '../contracts/city';

const { city } = defineProps<{ city: CityConfig }>();
const here = location.href;
</script>

<template>
  <ul>
    <li v-for="c in visibleCities()" :key="c.id">
      <span v-if="c.id === city.id" aria-current="true">{{ c.name }}<small>Siz shu yerdasiz</small></span>
      <a v-else :href="cityUrl(here, c.id)">{{ c.name }}<small>Shu shaharga o'tish</small></a>
    </li>
  </ul>
</template>

<style scoped>
ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
a,
span {
  display: grid;
  gap: 2px;
  padding: 14px 16px;
  border: 1px solid rgb(255 255 255 / 40%);
  border-radius: 10px;
  color: inherit;
  font-size: 18px;
  font-weight: 650;
  text-decoration: none;
}
a:hover {
  background: rgb(255 255 255 / 8%);
}
a:focus-visible {
  outline: 3px solid #facc15;
  outline-offset: 2px;
}
span {
  border-color: #facc15;
}
small {
  color: var(--quiet);
  font-size: 13px;
  font-weight: 400;
}
</style>
