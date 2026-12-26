// The guide's pages are written in Portuguese: they are the app's own manual, and translating all 23
// bodies is a decision for the person who owns the words (see the issue). What a model *always* sees,
// though, is the index of them, on every message, in the Tuca's prompt: 3,771 characters of
// Portuguese titles and summaries in an English workspace. This table is that index in English.
//
// One entry per page in src/core/guide/. A page with no entry here is a page the English prompt would
// still show in Portuguese, so test/model-facing-language.test.ts fails on a slug that exists in one and not the
// other, in either direction.
export const GUIDE_EN: Record<string, { title: string; summary: string }> = {
  agentes: {
    title: 'Agents',
    summary: 'Creating an agent, instructions, model, limits, tools and access, memory, appearance and archiving.'
  },
  aprovacoes: {
    title: 'Approvals',
    summary: 'What waits for your ok, how to decide, always allow, high-risk actions and expiry.'
  },
  autonomia: {
    title: 'Autonomy',
    summary: 'How far each agent goes on its own: the levels, what still asks with No guardrails, the guard against outside text.'
  },
  backup: {
    title: 'Team, import and backups',
    summary: 'Exporting and importing the team as a .md file, bringing agents over from OpenBot, Grok Bot or Hermes, and the database backups.'
  },
  celular: {
    title: 'Phone (iPhone and Telegram)',
    summary: 'The Tucano app on the iPhone, over the home Wi-Fi; or approvals, questions and the end of routines in your Telegram, with a bot of your own.'
  },
  comecar: {
    title: 'Starting on Tucano',
    summary: 'What Tucano is, the introduction, the Tuca, the sidebar and the Settings tabs.'
  },
  composio: {
    title: 'Composio: hundreds of apps through a third party',
    summary: 'The Composio connector: what it gives, the price in privacy (your data passes through its servers), how to connect and why every action asks for approval.'
  },
  'computador-emprestado': {
    title: 'Your computer on a server',
    summary: 'Lending your computer to a Tucano on a server, and where the agent works: on it or on the server.'
  },
  computadores: {
    title: 'Computer, folders, GitHub and browser',
    summary: "Where an agent runs commands (an isolated Linux or this computer), lent folders, services left running and the agent's browser."
  },
  conectores: {
    title: 'Connectors',
    summary: 'Connecting Tucano to your tools (Linear, GitHub, Notion…) over MCP: the store, custom ones, sign-in, whose account, classes and errors.'
  },
  cofre: {
    title: 'Cofre (vault)',
    summary: 'API keys, tokens and site logins the agents use without ever seeing the value: who may use one, approval per use, the browser sessions, the log and .env import.'
  },
  conversas: {
    title: 'Conversations, channels and threads',
    summary: 'Channels, direct messages, threads, mentions, who answers, editing and deleting messages, who joins on their own, stop and try again, images and dictation.'
  },
  harnesses: {
    title: 'Harnesses (MCP)',
    summary: 'Connect your harness (Claude Code, Codex, Cursor, OpenCode) to Tucano over MCP: from there it understands the team, talks to the agents and sets Tucano up.'
  },
  documentos: {
    title: 'Documents',
    summary: "The team's files, each in its folder: the folder rule, who sees it (people and agents), showing versus saving, versions, the trash and the accepted types."
  },
  'documentos-aprovacao': {
    title: 'Approval, Chegada and dates in Documents',
    summary: 'Folders that ask for approval, drafts and the official version, living documents, Chegada for dropping files in, dates and reminders, and asking the documents questions.'
  },
  google: {
    title: 'Google: Gmail, Calendar, Drive, Docs and Sheets',
    summary: 'Connecting the Google services: the app the person creates in Google Cloud once, the 6 steps (with the Developer Preview enrolment), the unverified-app warning and what to check when Google refuses.'
  },
  microsoft: {
    title: 'Microsoft: Outlook, OneDrive, Teams and SharePoint',
    summary: "Connecting a Microsoft account: Outlook.com (personal) or Microsoft 365 (work or school), the sign-in by code, Softeria's app, what a company may require and what is left out."
  },
  limites: {
    title: 'Limits, usage and pause',
    summary: "Each agent's monthly limit, the ceiling per reply, when a piece of work stops, replies that are cut or try again, Usage and limits, Report, pausing everything and quiet hours."
  },
  memoria: {
    title: 'Memory',
    summary: "What the agents know about you: how they learn, approve or leave it automatic, each agent's notes and the summary of long conversations."
  },
  motores: {
    title: 'Harnesses and accounts',
    summary: 'Where the agents run: the harnesses, how to sign in, extra accounts, the company gateway and the Jev router.'
  },
  organograma: {
    title: 'Team (who answers to whom)',
    summary: 'Who splits the work with whom: a map, not a fence. How to set it up, what happens in a request, questions, cancelling, failures and limits.'
  },
  problemas: {
    title: 'When something goes wrong',
    summary: "Diagnosing the common problems: an agent that doesn't answer, a harness without a sign-in, a connector asking for sign-in or failing, Docker off, limits, a routine that didn't run, an expired approval, a notification that doesn't arrive."
  },
  'receber-de-fora': {
    title: 'Receive from outside',
    summary: 'A routine a service on the internet (GitHub, Stripe, Linear, Zapier) starts: address, computer off, secrets and limits.'
  },
  rede: {
    title: 'Company network, proxy and antivirus',
    summary: "A connector that only fails on one network: a certificate that isn't accepted (a proxy or antivirus inspecting HTTPS), proxy, DNS, firewall, and what to do in each case."
  },
  'puxar-conversa': {
    title: 'Agents that write first',
    summary: 'An agent writes to you first about a deadline, an open question or a failing routine: when, how much, and how to turn it off.'
  },
  rotinas: {
    title: 'Routines',
    summary: 'An agent working on its own: at a time, when something new appears in a connector, when called (from here or outside), or when the conversation goes quiet.'
  },
  setores: {
    title: "Sectors (when the subject is another area's)",
    summary: 'Each team on the board is a sector with a head. How to name it, say what it solves and how a request goes from one sector to another (straight to whoever knows, or to the head).'
  },
  servidor: {
    title: 'Tucano on a server',
    summary: 'Running Tucano on a server of your own (a VPS or a machine at home) and using it through the browser: installing, reaching it, keeping it running and what changes.'
  },
  skills: {
    title: 'Skills',
    summary: "Recipes the agents follow for a kind of task: writing one, bringing one from Claude Code or Codex, approving the agents' proposals and going back to a version."
  },
  slack: {
    title: 'Slack',
    summary: "Connecting Slack: the internal app the person creates from a link, the 2 steps, the admin's approval and what to check when it doesn't connect."
  },
  time: {
    title: 'Team (several people in one Tucano)',
    summary: 'Using the same Tucano with other people: inviting, roles, what belongs to whom, For you, calling a person, who covers for me, routines, Activity, removing someone and the first invite.'
  },
  whatsapp: {
    title: 'WhatsApp',
    summary: "The team's WhatsApp numbers: linking by QR code or Meta's official API, choosing which contacts and groups each agent reads and answers, approving sends, the limits and what happens when a message arrives."
  },
  'leve-time': {
    title: 'Simple mode with a team',
    summary: 'Simple mode when more people share a Tucano: Conversations (people and groups), Replies, who looks after a group, Home, The whole team, People, Your accounts, Where you signed in, who did what, folders.'
  },
  'canais-fechados': {
    title: 'Closed channels, a conversation between two people, and whose ok it is',
    summary: 'With a team: the channel only the people picked read, who looks after it and what happens when they leave, the conversation between two people, and whose ok each kind of action of an agent waits for.'
  },
  loja: {
    title: 'Store',
    summary: 'How to add, publish and report agents and teams from Tucano and the community.'
  },
  leve: {
    title: 'Simple mode',
    summary: 'The simple way to see Tucano, without channels or tools: what changes, where each thing is and how to go back to Complete mode.'
  },
  tuca: {
    title: 'The Tuca',
    summary: 'What the Tuca does with a request, when he asks leave to do it himself, and the conversations with him.'
  },
  'wiki-git': {
    title: 'Wiki in git',
    summary: 'The wiki folder kept in a git repository (the Obsidian vault on GitHub, for example): connecting with a deploy key, what syncs, conflicts, read only, and Obsidian Git on the Mac.'
  },
  wiki: {
    title: 'Wiki',
    summary: 'What you and the team know, in linked pages: writing, importing from Obsidian, the curator that keeps it from the conversations, approving changes and the review.'
  },
  workspaces: {
    title: 'Workspaces',
    summary: 'Separating contexts (company and personal, for example): creating one choosing what to carry over, switching, duplicating, pausing, deleting, and what stays shared on the computer.'
  }
}
