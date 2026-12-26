// Runs scripts/mcp-gateway-e2e.ts inside Electron's utility process, where the app runs its core and
// the gateway (src/main/index.ts forks core.js with utilityProcess). Bundle it first:
//   npx esbuild scripts/mcp-gateway-e2e.ts --bundle --platform=node --format=esm --outfile=out/mcp-gateway-e2e.mjs
//   npx electron scripts/mcp-gateway-electron.cjs
// The child's lines come back through a file: on Windows a utility process has no console of its own.
const { app, utilityProcess } = require('electron')
const { existsSync, mkdtempSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

app.whenReady().then(() => {
  const out = join(mkdtempSync(join(tmpdir(), 'mcp-e2e-')), 'result.txt')
  const child = utilityProcess.fork(join(__dirname, '..', 'out', 'mcp-gateway-e2e.mjs'), process.argv.slice(2), { stdio: 'pipe', env: { ...process.env, TUCANO_E2E_OUT: out } })
  child.on('exit', (code) => {
    const text = existsSync(out) ? readFileSync(out, 'utf8') : ''
    process.stdout.write(text || `no result written (exit ${code})\n`)
    app.exit(text ? code : 1)
  })
})
app.on('window-all-closed', () => {})
