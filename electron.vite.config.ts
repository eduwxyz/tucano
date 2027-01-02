import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { controlList, nameControls } from './scripts/lib/usage-controls.mjs'

// Each bundle carries the catalog messages of its own code (locales/, ids grouped by where they
// are used): the window doesn't carry the agents' prompts, the core doesn't carry the window's
// labels. test/i18n.test.ts keeps each file to its own groups.
const catalogPart = (groups: string[]): Plugin => ({
  name: 'tucano-catalog-part',
  enforce: 'pre',
  transform(code, id) {
    if (!/[\\/]locales[\\/][^\\/]+\.json$/.test(id)) return null
    const all = JSON.parse(code) as Record<string, string>
    return { code: JSON.stringify(Object.fromEntries(Object.entries(all).filter(([k]) => groups.includes(k.slice(0, k.indexOf('.')))))), map: null }
  }
})

export default defineConfig({
  main: {
    plugins: [catalogPart(['core', 'main', 'server', 'shared']), controlList()],
    // The usage data's write-only key (src/core/usage-telemetry.ts), from the environment the build runs
    // in. Never in the repository: a build without it sends no usage data at all.
    define: { __TUCANO_TELEMETRY_SECRET__: JSON.stringify(process.env['TUCANO_TELEMETRY_SECRET'] ?? '') },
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
        input: { index: 'src/preload/index.ts', server: 'src/preload/server.ts', ask: 'src/preload/ask.ts', light: 'src/preload/light.ts' },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    plugins: [catalogPart(['ui', 'shared']), nameControls(), react()],
    // The app's window, and the bar of Tucano on screen (src/main/screen-ask.ts).
    build: { minify: true, rolldownOptions: { input: { index: 'src/renderer/index.html', ask: 'src/renderer/ask.html' } } }
  }
})
