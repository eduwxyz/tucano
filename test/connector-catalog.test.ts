import { describe, expect, it } from 'vitest'
import { CATALOG, catalogInput, CATEGORIES, entryOf, GOOGLE_APIS, ownAppOf, sameServer, searchCatalog, SLACK_SCOPES, slackAppLink } from '../src/shared/connector-catalog'
import { LOGOS } from '../src/renderer/src/connector-logos'

describe('the connector catalog', () => {
  it('lists each service once, at an https address, in a category that exists', () => {
    expect(CATALOG.length).toBe(58)
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(CATALOG.length)
    const remote = CATALOG.filter((c) => !c.local)
    expect(new Set(remote.map((c) => c.url)).size).toBe(remote.length)
    const categories = CATEGORIES().map((k) => k.id)
    for (const c of CATALOG) {
      if (!c.local) expect(new URL(c.url.replace('{site}', 'https://x.example').replace(/\{\w+\}/g, 'x')).protocol, c.name).toBe('https:')
      // Every {field} in what it adds is one it asks for.
      const asked = new Set((c.fields ?? []).map((f) => f.id))
      for (const [, k] of JSON.stringify([c.url, c.local]).matchAll(/\{(\w+)\}/g)) expect(asked, `${c.name}: {${k}}`).toContain(k)
      if (c.auth === 'token') expect(asked, c.name).toContain('token')
      expect(categories, c.name).toContain(c.category)
      expect(c.about().length, c.name).toBeGreaterThan(3)
    }
  })

  it('has a mark only for services in it', () => {
    for (const id of Object.keys(LOGOS)) expect(CATALOG.some((c) => c.id === id), id).toBe(true)
    for (const l of Object.values(LOGOS)) expect(l.hex).toMatch(/^[0-9A-F]{6}$/i)
  })

  it('knows a connector added by hand is the same server, however the address was typed', () => {
    expect(sameServer('https://MCP.linear.app/mcp/', 'https://mcp.linear.app/mcp')).toBe(true)
    expect(sameServer('https://mcp.linear.app/mcp', 'https://mcp.linear.app/sse')).toBe(false)
    expect(sameServer(undefined, 'https://mcp.linear.app/mcp')).toBe(false)
  })

  it('finds by name or by what the service does, without accents', () => {
    expect(searchCatalog('lin').map((c) => c.id)).toContain('linear')
    expect(searchCatalog('deploy').map((c) => c.id)).toEqual(expect.arrayContaining(['vercel', 'netlify', 'railway']))
    expect(searchCatalog('programacao').length).toBeGreaterThan(5) // the category's name
    expect(searchCatalog('cartoes banco').map((c) => c.id)).toEqual(['mofi'])
    expect(searchCatalog('paginas markdown').map((c) => c.id)).toEqual(['keenable'])
    expect(searchCatalog('edge functions').map((c) => c.id)).toEqual(['supabase'])
    expect(searchCatalog('analytics de produto').map((c) => c.id)).toEqual(['logbrew'])
    expect(searchCatalog('tiktok').map((c) => c.id)).toEqual(['monid'])
    expect(searchCatalog('youtube').map((c) => c.id)).toEqual(['monid'])
    expect(searchCatalog('reddit').map((c) => c.id)).toEqual(['monid'])
    expect(searchCatalog('1password').map((c) => c.id)).toEqual(['1password'])
    expect(searchCatalog('roam').map((c) => c.id)).toEqual(['roam'])
    expect(searchCatalog('zzz')).toEqual([])
    expect(searchCatalog('  ')).toHaveLength(CATALOG.length)
  })

  it('fills in what a service asks, however much of its address was pasted', () => {
    const get = (id: string) => CATALOG.find((c) => c.id === id)!
    expect(catalogInput(get('linear'))).toEqual({ name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth' })
    expect(catalogInput(get('1password'))).toEqual({ name: '1Password Environments', kind: 'stdio', command: '1password-mcp', args: [], env: {} })
    expect(catalogInput(get('monid'))).toEqual({ name: 'Monid', kind: 'remote', url: 'https://mcp.monid.ai/v1', auth: 'oauth' })
    expect(catalogInput(get('roam'))).toEqual({ name: 'Roam Virtual Office', kind: 'remote', url: 'https://api.ro.am/mcp', auth: 'oauth' })
    expect(catalogInput(get('mofi'))).toEqual({ name: 'Mofi', kind: 'remote', url: 'https://omofi.com.br/api/mcp', auth: 'oauth' }) // the server, not its page at /mcp
    expect(catalogInput(get('supabase'))).toEqual({ name: 'Supabase', kind: 'remote', url: 'https://mcp.supabase.com/mcp', auth: 'oauth' })
    expect(catalogInput(get('logbrew'))).toEqual({ name: 'LogBrew', kind: 'remote', url: 'https://logbrew.co/mcp', auth: 'oauth' })
    expect(catalogInput(get('keenable'))).toEqual({ name: 'Keenable', kind: 'remote', url: 'https://api.keenable.ai/mcp-public?keenable_title=tucano', auth: 'none' }) // keyless, no sign-in
    expect(catalogInput(get('github'), { token: ' github_pat_1 ' })).toMatchObject({ url: 'https://api.githubcopilot.com/mcp/', auth: 'token', token: 'github_pat_1' })
    expect(catalogInput(get('dynatrace'), { environment: 'https://ABC12345.apps.dynatrace.com/ui', token: 't' }).url).toBe(
      'https://abc12345.apps.dynatrace.com/platform-reserved/mcp-gateway/v0.1/servers/dynatrace-mcp/mcp'
    )
    expect(catalogInput(get('snowflake'), { account: 'org-acct.snowflakecomputing.com', database: 'DB', schema: 'S/../x', server: 'AG', token: 't' }).url).toBe(
      'https://org-acct.snowflakecomputing.com/api/v2/databases/DB/schemas/S%2F..%2Fx/mcp-servers/AG' // a value can't reach another path
    )
    expect(catalogInput(get('metabase'), { site: 'metabase.acme.com/' }).url).toBe('https://metabase.acme.com/api/metabase-mcp')
    expect(catalogInput(get('azure-devops'), { organization: 'https://dev.azure.com/contoso/Project' })).toEqual({ name: 'Azure DevOps', kind: 'stdio', command: 'npx', args: ['-y', '@azure-devops/mcp', 'contoso'], env: {} })
    expect(catalogInput(get('azure-devops'), { organization: 'contoso.visualstudio.com' }).args).toEqual(['-y', '@azure-devops/mcp', 'contoso'])
    expect(catalogInput(get('cloudwatch'), { profile: 'prod', region: 'US-EAST-1' })).toMatchObject({ command: 'uvx', env: { AWS_PROFILE: 'prod', AWS_REGION: 'us-east-1' } })
    expect(() => catalogInput(get('cloudwatch'), { profile: 'prod', region: ' ' })).toThrow(/Região|Region/)
    expect(() => catalogInput(get('metabase'), {})).toThrow()
  })

  it('knows which service a connector came from, from what was filled in', () => {
    const get = (id: string) => CATALOG.find((c) => c.id === id)!
    for (const [id, values] of [
      ['linear', {}],
      ['1password', {}],
      ['monid', {}],
      ['roam', {}],
      ['github', { token: 't' }],
      ['dynatrace', { environment: 'abc', token: 't' }],
      ['snowflake', { account: 'a', database: 'b', schema: 'c', server: 'd', token: 't' }],
      ['metabase', { site: 'https://bi.acme.com' }],
      ['azure-devops', { organization: 'contoso' }],
      ['cloudwatch', { profile: 'p', region: 'r' }],
      ['outlook', {}],
      ['microsoft-365', {}]
    ] as const)
      expect(entryOf(catalogInput(get(id), values))?.id, id).toBe(id)
    expect(entryOf({ kind: 'remote', url: 'https://bi.acme.com/api/other' })).toBeUndefined()
    expect(entryOf({ kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres'] })).toBeUndefined()
  })

  it("runs Softeria's server for Microsoft, with a short list of its tools and the sign-in a reader may use", () => {
    const get = (id: string) => CATALOG.find((c) => c.id === id)!
    const personal = catalogInput(get('outlook'))
    const work = catalogInput(get('microsoft-365'))
    // The server comes inside Tucano: its command is a name the core knows, not npx.
    expect(personal).toMatchObject({ kind: 'stdio', command: 'tucano:ms-365-mcp-server', args: [] })
    expect(work).toMatchObject({ kind: 'stdio', command: 'tucano:ms-365-mcp-server', args: ['--org-mode'] })
    // A personal account signs in on "consumers", or its session dies at the first renewal.
    expect(personal.env).toMatchObject({ MS365_MCP_TENANT_ID: 'consumers' })
    expect(work.env?.['MS365_MCP_TENANT_ID']).toBeUndefined()
    // An exact list, as one anchored pattern: the server's 200-odd tools are about a million characters of schemas.
    const listed = (env: Record<string, string> | undefined): string[] => /^\^\((.+)\)\$$/.exec(env?.['ENABLED_TOOLS'] ?? '')![1]!.split('|')
    expect(listed(personal.env)).toContain('login')
    expect(listed(personal.env)).toContain('send-draft-message')
    expect(listed(personal.env)).not.toContain('send-mail') // sending goes through a draft
    expect(listed(personal.env)).not.toContain('send-chat-message') // Teams is work only
    expect(listed(work.env)).toEqual(expect.arrayContaining(['list-chats', 'send-chat-message', 'search-sharepoint-sites']))
    expect(listed(work.env)).not.toContain('list-channel-messages') // takes a permission only an admin grants
    for (const id of ['outlook', 'microsoft-365']) {
      expect(get(id).readTools).toEqual(['login'])
      expect(get(id).by).toBe('Softeria') // not "the official server"
      expect(get(id).note?.()).toMatch(/código|code/)
    }
    expect(get('microsoft-365').note?.()).toMatch(/admin/)
  })

  it('runs 1Password Environments on this computer, with writes and local mounts off by default', () => {
    const op = CATALOG.find((c) => c.id === '1password')!
    expect(op.category).toBe('dev')
    expect(op.note?.()).toMatch(/1Password/)
    expect(op.note?.()).toMatch(/Integrar com clientes MCP|Integrate with MCP clients/)
    expect(op.readTools).toEqual(['authenticate'])
    expect(op.offTools).toEqual(['append_secrets', 'create_environment', 'rename_environment', 'create_local_env_file'])
    // A connector added by hand with the same command is recognized as this one.
    expect(entryOf({ kind: 'stdio', command: '1password-mcp', args: [] })?.id).toBe('1password')
  })

  it('keeps Roam personal and says an admin may need to approve it', () => {
    const roam = CATALOG.find((c) => c.id === 'roam')!
    expect(roam.scope).toBe('person')
    expect(roam.note?.()).toMatch(/admin/i)
  })

  it('warns, before connecting, when the data goes through a third party or costs money', () => {
    const composio = CATALOG.find((c) => c.id === 'composio')!
    expect(catalogInput(composio)).toEqual({ name: 'Composio', kind: 'remote', url: 'https://connect.composio.dev/mcp', auth: 'oauth' })
    expect(composio.about()).toMatch(/Composio/) // on the card, too
    expect(composio.warning?.()).toMatch(/Composio/)
    expect(searchCatalog('composio').map((c) => c.id)).toEqual(['composio'])
    const monid = CATALOG.find((c) => c.id === 'monid')!
    expect(monid.about()).toMatch(/TikTok/)
    expect(monid.warning?.()).toMatch(/Monid/)
    expect(monid.warning?.()).toMatch(/pago|custam/i)
    expect(searchCatalog('monid').map((c) => c.id)).toEqual(['monid'])
    // Only the ones that go through someone else's servers say so.
    expect(CATALOG.filter((c) => c.warning).map((c) => c.id)).toEqual(['composio', 'monid'])
  })

  it("signs in to Google's five with the person's app, asking only what their tools need", () => {
    const google = CATALOG.filter((c) => c.app?.provider === 'google')
    expect(google.map((c) => c.id)).toEqual(['gmail', 'google-calendar', 'google-drive', 'google-docs', 'google-sheets'])
    for (const c of google) {
      expect(c.category, c.name).toBe('google')
      expect(c.url, c.name).toMatch(/^https:\/\/\w+mcp\.googleapis\.com\/mcp\/v1$/)
      expect(LOGOS[c.id], c.name).toBeDefined()
      for (const s of c.app!.scopes) expect(s, c.name).toMatch(/^https:\/\/www\.googleapis\.com\/auth\/[\w.]+$/)
    }
    // Nothing that sends email or deletes it for good, nor Drive's full access.
    const all = google.flatMap((c) => c.app!.scopes)
    expect(all).not.toContain('https://mail.google.com/')
    expect(all).not.toContain('https://www.googleapis.com/auth/gmail.send')
    expect(all).not.toContain('https://www.googleapis.com/auth/drive')
    expect(ownAppOf('https://gmailmcp.googleapis.com/mcp/v1/')).toEqual({ provider: 'google', scopes: ['https://www.googleapis.com/auth/gmail.modify'] })
    expect(ownAppOf('https://mcp.linear.app/mcp')).toBeUndefined()
    // Each service's API and its MCP one, turned on in one page.
    expect(GOOGLE_APIS).toEqual(expect.arrayContaining(['calendar-json.googleapis.com', 'calendarmcp.googleapis.com', 'gmail.googleapis.com', 'gmailmcp.googleapis.com']))
    expect(GOOGLE_APIS).toHaveLength(10)
  })

  it("makes Slack's app from a link, with MCP on and the address the sign-in comes back to", () => {
    expect(ownAppOf('https://mcp.slack.com/mcp')).toEqual({ provider: 'slack', scopes: SLACK_SCOPES })
    const link = new URL(slackAppLink('http://localhost:47717/oauth/callback'))
    expect(`${link.origin}${link.pathname}`).toBe('https://api.slack.com/apps')
    expect(link.searchParams.get('new_app')).toBe('1')
    const manifest = JSON.parse(link.searchParams.get('manifest_json')!)
    expect(manifest.settings.is_mcp_enabled).toBe(true)
    expect(manifest.oauth_config.redirect_urls).toEqual(['http://localhost:47717/oauth/callback'])
    expect(manifest.oauth_config.scopes.user).toEqual(SLACK_SCOPES)
    expect(manifest.oauth_config.scopes.bot).toBeUndefined() // the agents act as the person, with a user token
  })
})
