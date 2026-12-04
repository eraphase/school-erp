/* global process */
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const configuredApiTarget = process.env.VITE_DEV_API_TARGET || env.VITE_DEV_API_TARGET;
  const devApiTarget = configuredApiTarget && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(configuredApiTarget)
    ? configuredApiTarget
    : 'http://127.0.0.1:5001';

  return {
    plugins: [react(), tailwindcss()],
    // The workspace hoists a second React copy to the repo root, and
    // @react-three/fiber resolves against it. Dedupe so the orb and the app
    // share ONE React instance (otherwise r3f's <Canvas> throws
    // "Invalid hook call / Cannot read properties of null (reading 'useMemo')").
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: ['three', '@react-three/fiber'],
    },
    server: {
      proxy: {
        '/api': devApiTarget,
        '/socket.io': {
          target: devApiTarget,
          ws: true,
        },
      },
    },
    build: {
      chunkSizeWarningLimit: 1200,
    },
  };
});
