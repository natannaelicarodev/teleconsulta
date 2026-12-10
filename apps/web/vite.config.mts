/// <reference types='vitest' />
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
import { assertPublicSignalingUrl } from './src/lib/signaling-url.js';

export default defineConfig(({ mode }) => {
  // Only the deploy-web job sets REQUIRE_PUBLIC_SIGNALING_URL. Local builds,
  // CI builds and `npm run verify` fall back to http://localhost:3000.
  if (process.env['REQUIRE_PUBLIC_SIGNALING_URL'] === 'true') {
    const env = loadEnv(mode, import.meta.dirname, 'VITE_');
    assertPublicSignalingUrl(env['VITE_SIGNALING_URL']);
  }

  return {
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/apps/web',
    server: {
      port: 4200,
      host: 'localhost',
    },
    preview: {
      port: 4300,
      host: 'localhost',
    },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    plugins: [react(), tailwindcss(), nxReadySignal()],
    // Uncomment this if you are using workers.
    // worker: {
    //  plugins: [],
    // },
    build: {
      outDir: './dist',
      emptyOutDir: true,
      reportCompressedSize: true,
      commonjsOptions: {
        transformMixedEsModules: true,
      },
    },
    test: {
      name: 'web',
      watch: false,
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test-utils/setup.ts'],
      include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
      reporters: ['default'],
      coverage: {
        reportsDirectory: './test-output/vitest/coverage',
        provider: 'v8' as const,
      },
    },
  };
});
