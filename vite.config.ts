import { defineConfig } from 'vite';

// Vite設定：GitHub Pages等でも相対パスで動作するよう base を './' に設定
export default defineConfig({
  base: './',
  server: {
    port: 5173,
    open: false,
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
