import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: { index: 'src/main/index.ts', core: 'src/core/index.ts', server: 'src/server/index.ts' }
      }
    }
  },
  // Sandboxed preloads must be CommonJS.
  preload: {
    build: {
      rolldownOptions: {
        input: { index: 'src/preload/index.ts', server: 'src/preload/server.ts', tray: 'src/preload/tray.ts' },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    plugins: [react()],
    // The app's page, and the panel under the toucan in a Mac's menu bar (src/main/tray-panel.ts).
    build: { rolldownOptions: { input: { index: 'src/renderer/index.html', tray: 'src/renderer/tray.html' } } }
  }
})
