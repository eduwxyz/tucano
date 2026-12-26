# Vault
> API keys, tokens and site logins that agents use without seeing the value: who can use them, approval per use, request in chat, browser sessions, log and .env.

The Vault is at the bottom of the sidebar, below **Connectors**. Each key has an environment variable name (`STRIPE_KEY`) and a value, encrypted in the system keychain, that never shows again: only the end (`••••a1b2`). A 1Password reference (`op://Vault/Item/field`) also works, read on each use.

## How the agent uses it
An agent with a computer asks for a key by name in the command: Tucano checks it was allowed, puts the value as an environment variable **only in that command** and replaces it with `[vault:STRIPE_KEY]` in whatever the command prints, before the agent reads it. The steps show which key was used. A service (`start_service`) also takes keys while it runs. Without a computer, it uses them only through connectors.

## Site logins
On the **Logins** tab: site, user and password (or `op://`). Allowed for an agent with a browser, the app types it at the exact site address and the agent never sees the password. One login per site for each agent; you can also save it on its page.

## Sessions
The **Sessions** tab lists where each agent's browser is signed in: in a team, yours and, for an admin, the team's. **Sign out** closes one site; **Sign out of all**, everything, even from before this version.

## When a key is missing
The agent asks in chat, in a card with the key name (or site) and reason. Anyone in the conversation can paste it there: it goes straight to the Vault, not through the conversation or the agent, which continues on its own. Once pasted, it stays among yours (only an admin marks **Save to the team**). If the key already exists, the card offers **Allow**: a team key, only an admin.

## Who can use it
A new key is not valid for any agent. On the key itself (Edit) or on the agent's page (**Tools › Vault keys**), mark who can use it. With a key that is not theirs, the agent does not run the command and learns which ones it has.

## Ask for approval on each use
Turned on, every command that uses the key waits for approval, with the whole command in view. Good for money or production. Such a key does not go into a service.

## Team and mine
In a Tucano with people, the Vault has two drawers:
- **Team:** only an admin creates, changes and allows. Agents use them in any job.
- **Mine:** anyone can create their own. No one else sees them, and an agent uses one only in a job that person asked for. A same-named key of yours takes the team one's place in your requests. In connectors it is similar: see **conectores**.

## Import a .env
**Import .env** shows each line before saving: new, already exists (replaces the value only if you mark it) or does not go in. None is allowed for any agent.

## In connectors
A connector variable can point to a team key: `vault:STRIPE_KEY`. Changed in the Vault, it changes in the connector on the next connection.

## Log
The **Log** tab shows each use: which key or login, which agent, who the work was for and a link to the conversation. Never the value. An admin sees team uses; each person, their own.

## Names that are not allowed
Terminal names (`PATH`, `HOME`, `LD_…`, `TUCANO_…` and the like) cannot be keys.
