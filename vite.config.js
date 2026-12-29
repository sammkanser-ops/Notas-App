import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  define: {
    __DEV_BUILD__: mode === 'devbench' ? 'true' : 'false',
  },
  plugins: [viteSingleFile()],
  server: { open: '/app.html' },
  build: {
    outDir: mode === 'devbench' ? 'dist-dev' : 'dist',
    assetsInlineLimit: 100000000,
    rollupOptions: { input: 'app.html' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
  },
}));
