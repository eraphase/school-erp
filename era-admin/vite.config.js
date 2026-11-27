import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const env = loadEnv(mode, root, '');
  const configuredTarget = process.env.VITE_DEV_API_TARGET || env.VITE_DEV_API_TARGET;
  const target = configuredTarget && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(configuredTarget)
    ? configuredTarget
    : 'http://127.0.0.1:5001';

  return {
    root,
    plugins: [react()],
    server: {
      port: 5174,
      strictPort: true,
      proxy: {
        '/api': target,
      },
    },
  };
});
