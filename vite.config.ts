import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: false },
  test: { include: ['tests/unit/**/*.test.ts'] },
} as never);
