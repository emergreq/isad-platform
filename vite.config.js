import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    allowedHosts: [
      new URL(process.env.APP_ORIGIN || 'http://localhost:5173').hostname
    ],
    proxy: {
      '/api': 'http://localhost:3000'
    },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/work/**',
        '**/private/**'
      ]
    }
  }
});
