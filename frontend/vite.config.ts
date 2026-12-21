import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In dev, /feedback is proxied to the NestJS API so there is no CORS or base-URL config to think about.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/feedback': process.env.API_URL ?? 'http://localhost:3000' },
  },
});
