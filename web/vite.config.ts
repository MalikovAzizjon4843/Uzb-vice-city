import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { brand } from './src/config/brand.ts';

export default defineConfig({
  // A missing city file must answer 404 instead of index.html.
  appType: 'mpa',
  // The page and the API have one origin, as in production. Start the server with `npm run server`.
  server: { proxy: { '/api': { target: 'http://localhost:8080', ws: true } } },
  plugins: [
    vue(),
    {
      name: 'brand-html',
      transformIndexHtml: (html) =>
        html.replaceAll('%GAME_NAME%', brand.name).replaceAll('%GAME_TAGLINE%', brand.tagline),
    },
  ],
  build: {
    target: 'es2023',
    // Rapier carries its WebAssembly inline. The real limit is checked by scripts/check-size.mjs.
    chunkSizeWarningLimit: 5000,
  },
  test: { include: ['test/**/*.test.ts'] },
});
