# Settings, in a window

Settings opens over the conversation, in the same window as Connectors: a menu of nine pages at the left and one
line per thing at the right, with its control always in the same place. What needs more room opens a page of its
own behind its line, so no page grows into a wall.

One rule decides where a control goes: **Settings is the team, an agent's page is the agent.** What goes for
everyone is here; what is one agent's alone (its model, how far it goes alone, its limit, its computer) is on that
agent's page, in the same window and with the same lines.

## The pages

`src/renderer/src/settings-structure.ts` declares every subject once: its id, the page it is on, whether it is
behind a line (`sub`), its name, the settings keys it owns, its scope and who can see it.

| Page | Subjects |
| --- | --- |
| General | Appearance · Notifications · Conversations · Tucano on screen · Workspace's name · Feedback · Updates |
| You | Your name · What they need to know · Tucano account |
| Team rules | How far they go alone · Rules by action · Limits · Routines · Tuca |
| AI models | Connected AIs · Accounts · Team model and reserve · Every agent's model |
| Computer | This computer, lent or not, and the others · Opening on another computer · Tucanos on a server · Opening with the computer |
| Phone | iPhone · WhatsApp · Telegram |
| People | People · Who changed what |
| Your data | Full copy · Move the team · Data and deletion |
| Advanced | Router · Memory · Brakes · Browser · Classifiers · MCP access · Traces · Introduction |

A page shows only when this person has a subject in it, so a member never sees an empty one.

## The team's choice and an agent's own

Three things have a choice for the team and may have another for one agent: how far it goes alone
(`settings.autonomy`), the model (`settings.defaultModel`) and the monthly limit (`settings.defaultLimit`).

- Under the team's choice, `Exceptions` (`TeamRules.tsx`) names whoever is out of it ("All but Nina: Careful"). One
  agent opens its page; more of them open the list.
- On the agent's page the first option is **Follow the team**, and the line says whose the choice is.
- An agent that follows the team keeps the team's model and limit written on it (`followsModel`, `followsLimit`), so
  everything that reads an agent's model stays as it was; changing the team's rewrites the followers
  (`src/core/team-defaults.ts`). A model or limit changed any other way (a phone, MCP, the Tuca) is the agent's own.
- An install from before the team had a model takes the one most of its agents use, and the agents already on it
  follow it. No agent changes what it runs on.

## Finding a setting

The search looks at each subject's name and at `settingsTerms` (the controls in it, as a person would call them),
ignoring accents and case, among the subjects this person sees, and at the agents by name. Picking one opens its page,
at it. Names of the old tabs still work in a link (`settingsTabAliases`).

## Adding a control

1. Declare the subject, or extend the existing one, in `settings-structure.ts`, with the settings keys it writes, and
   add the words a person would search it by to `settingsTerms`.
2. List that subject in `tabSections` for its page.
3. Draw it in `Settings.tsx` inside `<Subject id="<id>">`, as a `Line` in a `Block` (`Lines.tsx`). If it needs more
   than one control, give it a `sub` and a line that opens it.

`npm run check:settings` checks the three against each other and fails when a declared subject is never drawn,
something drawn belongs to no subject, two subjects own the same key, or a key is not in `Settings`. The placement
judgement itself stays the review in the pull request.
