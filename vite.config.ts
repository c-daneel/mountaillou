import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    __ASSET_VER__: JSON.stringify(Date.now().toString(36)),
  },
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/examples/jsm/postprocessing')) {
            return 'three-postfx';
          }
          if (id.includes('node_modules/three')) {
            return 'three-core';
          }
        },
      },
    },
  },
});
