# Connectors
> Connecting Tucano to your tools (Linear, GitHub, Notion…) over MCP: the store, the custom ones, sign-in, tool classes and errors.

A connector is an MCP server: it gives the agents a service's tools (read issues, send a message, query a database). Agents only use a connector you allowed on their own page, and only at the level you chose.

## Adding from the store
1. Open **Connectors** in the sidebar.
2. Search for the service (**Search connectors**) or pick by category.
3. **Connect**: the login opens in the browser. The access stays on this computer. Some ask first for your instance's address or a token (GitHub, Dynatrace, Snowflake, Metabase), and Azure DevOps and AWS CloudWatch run the official server on your computer (they need Node.js or uv).
4. Give agents access: on each one's page, **Tools** › **Tools and access**.

## Google and Slack
Gmail, Calendar, Drive, Docs and Sheets need your own app in Google Cloud, created once: see **google**. Slack needs an app of yours too, internal to your workspace: see **slack**.

## Composio
Composio connects hundreds of apps with nothing to configure, but your data passes through it and access to your accounts stays with it: see **composio**.

## Custom
**Add custom** for any MCP server:
- **Remote (URL)**: the **MCP server URL** and the **Authentication**: **OAuth** (opens the browser to authorize), **Token** (goes in the Authorization: Bearer header) or **None**.
- **Local (command)**: **Command**, **Arguments** and **Environment variables** (one per line, NAME=value). It runs on your computer, as you: only commands you trust.

To change one later, **Settings** › **Edit** on the connector: the agents keep their access, and a saved value changes only if you type over it.

**Import MCP** brings the servers from your harnesses, one or all.

Credentials are encrypted in the system keychain and never show again. Instead of a token or a variable you can put a 1Password reference (`op://Vault/Item/field`): Tucano keeps only the reference and reads the value with the 1Password CLI on each connection. To change a token, **Token (replaces the current one)**.

## A connector's tools
On the connector's page each tool has a **Class**: **reading**, **writing** or **sensitive** (sending something to other people and deleting are sensitive by default), and can be marked **High risk** or turned off. New tools come in turned off. Sensitive ones ask for approval based on **autonomia**. **Who uses it:** shows the agents with access.

On the agents, the level per connector is **No access**, **Read** (only the reading ones) or **Read and write**.

## States
**connected**, **connecting…**, **needs authorizing**, **did not connect** or **disconnected**. A connector that fails in a reply shows the reason in red on the step, and the agent gets the same reason.

## When it goes wrong
- **needs authorizing**: **Authorize in the browser** and sign in again. An OAuth connector renews by itself between app launches; if the server refuses the renewal, it asks for the login again.
- **did not connect**: **Connect again**, or check the address and the login. Company network, proxy or antivirus: see **rede**.
- The authorization request expired: close it and click **Connect** again.
- One of the Google ones or Slack not connecting: see **google** or **slack**.
- A tool that does not show: check that it is on on the connector's page and the agent's level; **Refresh tools**.
- **Remove** takes access away from every agent; to have it back, add it again.
