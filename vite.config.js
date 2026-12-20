/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const threeCDN = 'https://cdn.jsdelivr.net/npm/three@0.179.1';
const isThree = id => id === 'three' || id.startsWith('three/addons/');

export default defineConfig({
  appType: 'mpa',
  base: './',
  // Vite dev resolves the native import-map dependencies without an npm copy.
  resolve: {
    alias: [
      { find: /^three$/, replacement: `${threeCDN}/build/three.module.js` },
      { find: /^three\/addons\//, replacement: `${threeCDN}/examples/jsm/` },
    ],
  },
  test: {
    environment: 'node',
  },
  build: {
    rolldownOptions: {
      external: isThree,
      input: [
        fileURLToPath(new URL('./index.html', import.meta.url)),
        fileURLToPath(new URL('./demo/index.html', import.meta.url)),
      ],
    },
  },
});
