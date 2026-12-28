import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [viteSingleFile()],
  server: { open: '/app.html' },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 100000000,
    rollupOptions: { input: 'app.html' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
  },
});
