import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

function precache(): Plugin {
  return {
    name: 'saarah-zoo-precache',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(name => !name.endsWith('.map')).sort();
      const revision = assets.join('|').split('').reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
      this.emitFile({ type: 'asset', fileName: 'precache-manifest.js', source: `self.__SZ_BUILD = "${revision.toString(16)}";\nself.__SZ_PRECACHE = ${JSON.stringify(assets)};\n` });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [precache()],
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: false },
  test: { include: ['tests/unit/**/*.test.ts'] },
} as never);
