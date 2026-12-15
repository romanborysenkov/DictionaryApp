import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /api is proxied to the C++ server (DICT_API_TARGET in Docker, localhost:8090 otherwise).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5190,
    strictPort: true,
    proxy: {
      '/api': { target: process.env.DICT_API_TARGET ?? 'http://localhost:8090', changeOrigin: true },
    },
  },
});
