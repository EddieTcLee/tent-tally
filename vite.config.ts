import { defineConfig } from 'vite';

// Served from https://<user>.github.io/<repo>/ — relative base keeps it working under any repo name.
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
});
