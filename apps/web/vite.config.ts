import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Workspace paketlari manba (src) dan olinadi: `apps/web` ni build qilish
 * uchun paketlarning `dist/` papkasi shart emas, tiplar va kod bir xil manbadan.
 * tsconfig.json dagi `paths` bilan aynan bir xil xarita.
 */
const pkg = (name: string) => fileURLToPath(new URL(`../../packages/teztype-${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@teztype\/core$/, replacement: pkg('core') },
      { find: /^@teztype\/dictionary$/, replacement: pkg('dictionary') },
      { find: /^@teztype\/bot-ai$/, replacement: pkg('bot-ai') },
      { find: /^@teztype\/matchmaking$/, replacement: pkg('matchmaking') },
      { find: /^@teztype\/protocol$/, replacement: pkg('protocol') },
    ],
  },
  server: { port: 5173 },
  build: { target: 'es2022', sourcemap: 'hidden', chunkSizeWarningLimit: 1500 },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    environment: 'node',
  },
});
