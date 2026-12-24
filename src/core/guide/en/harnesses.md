# Harnesses (MCP)
> Connect your harness (Claude Code, Codex, Cursor, OpenCode) to Tucano over MCP: from there, it understands the team, talks to the agents and configures Tucano.

Tucano is also an MCP server. Connected to it, the harness you already use day to day sees the team, sends messages to the agents and waits for the answer, and creates or changes agents, channels, routines, skills, connectors and memories, as you would in the screens. A common use: ask the harness "create in Tucano the equivalent of the agents and skills you have".

## Connect
In **Settings › Harnesses**:
- In the desktop app, **Connect in one click** writes the address and a new key into the configuration of Claude Code, Codex, Cursor or OpenCode. If a `tucano` entry already exists, it asks before replacing it. With the harness open, restart its session.
- Anywhere, **Generate a key** gives the key (shown once only) and what to paste into each harness: the Claude Code command, the Codex `config.toml` snippet, the Cursor and OpenCode JSON, or the address and header for another one.

The address changes with where Tucano runs:
- **On the computer:** `http://127.0.0.1:47817/mcp` (another workspace has another port). Only programs on the same computer can reach it, and only with Tucano open. claude.ai and ChatGPT cannot reach it.
- **On a server or on Tucano Pro:** the server address with `/mcp` at the end (`https://<name>.pro.tucano.sh/mcp`).

## What each key can do
Each key belongs to a person and acts as them: it sees what they see and changes what they can change in the app, checked on every call. When generating, choose how far it goes:
- **Read:** understands Tucano and sees the team, the conversations and what ran.
- **Talk:** also sends messages to the agents and waits for the answer.
- **Configure** (the default): also creates and changes agents, channels, routines, skills, connectors and memories.

No key deletes anything, decides an approval, touches people, invites, logins or secrets, or loosens a tool's approval: that stays in the app.

## What you see of what it did
- The message the harness sends appears in the conversation as yours. The agent knows it came from the harness and that the answer is read there.
- What it creates or changes appears in **Approvals** ("Claude Code created 2 agents and 1 routine") and, with a team, in **Activity**.
- A memory sent by the harness stays pending in the agent's **Memory** tab until you accept it.
- Creating something with a name that already exists returns what exists, without changing anything.

## Remove access
In **Settings › Harnesses › Your keys**, **Remove** cuts the harness off right away. Removing a person from Tucano removes all their keys.
