import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: '日和 · Hiyori',
        short_name: 'Hiyori',
        start_url: '/',
        display: 'standalone',
        background_color: '#f7f8f4',
        theme_color: '#116c60',
        icons: [192, 512].map((n) => ({
          src: '/icon-' + n + '.png',
          sizes: n + 'x' + n,
          type: 'image/png',
        })),
      },
      workbox: {
        globPatterns: ['**/*.{css,js,html,png,webp}'],
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /^\/api\/(catalog|glossary|policies)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'hiyori-public', networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
