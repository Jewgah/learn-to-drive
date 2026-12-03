import { defineConfig } from 'vite';

export default defineConfig({ base: '/learn-to-drive/',
  // three's Draco loader finds its decoder files next to itself; pre-bundling three in dev would move it away from them.
  optimizeDeps: { exclude: ['three'] }, build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
