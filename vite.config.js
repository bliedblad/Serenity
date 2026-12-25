import { defineConfig } from 'vite';
import path from 'path';
import { buildOffline } from './tools/build-offline.js';

function stillnessOfflinePlugin() {
  return {
    name: 'stillness-offline',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve('docs');
      const result = buildOffline(outDir);
      console.log('stillness-offline: ' + result.files.length + ' precache entries, version ' + result.version);
    },
  };
}

export default defineConfig({
  base: '/Stillness/',
  root: '.',
  publicDir: 'public',
  plugins: [stillnessOfflinePlugin()],
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
});
