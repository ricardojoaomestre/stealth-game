/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

import { cpSync, existsSync } from 'node:fs';

const threeCDN = 'https://cdn.jsdelivr.net/npm/three@0.179.1';
const howlerCDN = 'https://cdn.jsdelivr.net/npm/howler@2.2.4/+esm';
const isThree = id => id === 'three' || id.startsWith('three/addons/');
const isExternal = id => isThree(id) || id === 'howler';

export default defineConfig({
  appType: 'mpa',
  base: './',
  // Vite dev resolves the native import-map dependencies without an npm copy.
  resolve: {
    alias: [
      { find: /^three$/, replacement: `${threeCDN}/build/three.module.js` },
      { find: /^three\/addons\//, replacement: `${threeCDN}/examples/jsm/` },
      { find: /^howler$/, replacement: howlerCDN },
    ],
  },
  test: {
    environment: 'node',
  },
  plugins: [{
    name: 'copy-sfx-assets',
    closeBundle() {
      if (existsSync('assets')) cpSync('assets', 'dist/assets', { recursive: true });
    },
  }],
  build: {
    rolldownOptions: {
      external: isExternal,
      input: [
        fileURLToPath(new URL('./index.html', import.meta.url)),
        fileURLToPath(new URL('./demo/index.html', import.meta.url)),
      ],
    },
  },
});
