import { defineConfig } from 'vite';
import path from 'path';
import { buildOffline, computeBuildVersion } from './tools/build-offline.js';

function stillnessOfflinePlugin(buildVersion) {
  return {
    name: 'stillness-offline',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve('docs');
      const result = buildOffline(outDir, buildVersion);
      console.log('stillness-offline: ' + result.files.length + ' precache entries, version ' + result.version);
    },
  };
}

export default defineConfig(({ command }) => {
  const buildVersion = command === 'build' ? computeBuildVersion() : 'dev';
  return {
    base: '/Serenity/',
    root: '.',
    publicDir: 'public',
    define: {
      __SERENITY_BUILD_VERSION__: JSON.stringify(buildVersion),
    },
    plugins: [stillnessOfflinePlugin(buildVersion)],
    build: {
      outDir: 'docs',
      emptyOutDir: true,
      assetsDir: 'assets',
    },
  };
});
