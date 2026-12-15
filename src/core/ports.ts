// mcp: where the desktop answers MCP for the person's harnesses (src/core/mcp-http.ts), on 127.0.0.1 only.
// The desktop registry reserves all three. Standalone processes default to webhook + 100.
export function workspacePorts(env: NodeJS.ProcessEnv = process.env): { webhook: number; git: number; mcp: number } {
  const read = (key: string, fallback: number): number => {
    const port = env[key] === undefined ? fallback : Number(env[key])
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`Invalid ${key}`)
    return port
  }
  const webhook = read('TUCANO_WEBHOOK_PORT', 47717)
  const git = read('TUCANO_GIT_PORT', 47718)
  const mcp = read('TUCANO_MCP_PORT', webhook + 100)
  if (webhook === git || mcp === webhook || mcp === git) throw new Error('Workspace ports must be different')
  return { webhook, git, mcp }
}
