import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works in any folder, such as username.github.io/snowsnipe/.
  base: './',
  server: { port: 3000, strictPort: true },
  preview: { port: 3000, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
