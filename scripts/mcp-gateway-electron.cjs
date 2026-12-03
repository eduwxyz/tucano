// Runs scripts/mcp-gateway-e2e.ts inside Electron's utility process, where the app runs its core and
// the gateway (src/main/index.ts forks core.js with utilityProcess). Bundle it first:
//   npx esbuild scripts/mcp-gateway-e2e.ts --bundle --platform=node --format=esm --outfile=out/mcp-gateway-e2e.mjs
//   npx electron scripts/mcp-gateway-electron.cjs
const { app, utilityProcess } = require('electron')
const { join } = require('node:path')

app.whenReady().then(() => {
  const child = utilityProcess.fork(join(__dirname, '..', 'out', 'mcp-gateway-e2e.mjs'), [], { stdio: 'inherit' })
  child.on('exit', (code) => app.exit(code))
})
app.on('window-all-closed', () => {})
