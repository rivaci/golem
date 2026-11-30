import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5190, strictPort: true },
  preview: { port: 5191, strictPort: true },
  build: { chunkSizeWarningLimit: 800 }, // Three.js alone weighs about 600 kB
  test: { include: ['tests/**/*.test.ts'] },
});
