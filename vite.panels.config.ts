import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// The page where the panels are written (src/panels-page), which goes to tucano.sh/paineis/ with the site: site/build.mjs
// runs this. It draws a panel with the app's own component, so what is seen there is what the app shows.
export default defineConfig({
  root: fileURLToPath(new URL('./src/panels-page', import.meta.url)),
  base: '/paineis/',
  plugins: [react()],
  json: { stringify: true, namedExports: false },
  build: { outDir: fileURLToPath(new URL('./site/dist/paineis', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 4_000 },
  server: { proxy: { '/api': process.env['TUCANO_SITE'] ?? 'http://127.0.0.1:8787' } }
})
