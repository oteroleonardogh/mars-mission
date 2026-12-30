import { defineConfig } from 'vite';

// The browser app lives in index.html + src/client. Express serves the build
// output in `npm start` and mounts Vite itself as middleware in `npm run dev`.
export default defineConfig({
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    // three.js alone is larger than Vite's default 500 kB warning threshold.
    chunkSizeWarningLimit: 800,
  },
});
