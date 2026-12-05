import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: { input: { main: 'index.html', lab: 'lab.html', renderLab: 'render-lab.html', uiLab: 'ui-lab.html', galleryLab: 'gallery-lab.html' } },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
