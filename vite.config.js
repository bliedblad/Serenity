import { defineConfig } from 'vite';
import path from 'path';
import { buildOffline, computeBuildVersion, readAppVersion } from './tools/build-offline.js';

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

function serenityAppVersionHtmlPlugin(appVersion) {
  return {
    name: 'serenity-app-version-html',
    transformIndexHtml(html) {
      return html.split('__SERENITY_APP_VERSION__').join(appVersion);
    },
  };
}

export default defineConfig(({ command }) => {
  const buildVersion = command === 'build' ? computeBuildVersion() : 'dev';
  const appVersion = readAppVersion();
  return {
    base: '/Serenity/',
    root: '.',
    publicDir: 'public',
    define: {
      __SERENITY_BUILD_VERSION__: JSON.stringify(buildVersion),
      __SERENITY_APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [serenityAppVersionHtmlPlugin(appVersion), stillnessOfflinePlugin(buildVersion)],
    build: {
      outDir: 'docs',
      emptyOutDir: true,
      assetsDir: 'assets',
    },
  };
});
