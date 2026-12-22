import { defineConfig } from 'vite';

// Relative base: the same build works on GitHub Pages and inside a native web view.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
