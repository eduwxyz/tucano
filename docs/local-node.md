**English** · [Português](local-node.pt-BR.md)

# Your computer lent to a Tucano on a server

When Tucano runs on a server ([Tucano on a server](server.md)) or on Tucano Pro, its agents lose what only exists on your computer: the terminal, your projects, the browser with your sign-ins, your apps and local connectors. Lending your computer gives that back: the server's agents use your computer as a connector, under the same approvals as always.

Thanks to [@pedrojaques99](https://github.com/pedrojaques99), who designed and built the node.

## Turning it on

1. In the desktop app, open the server's Tucano (the name at the foot of the sidebar lists it; the first time, **Settings › Computer › Add a Tucano on a server**, with the link it gives you).
2. In its **Settings › Computer**, under **This computer**, click **Lend**. The app asks you to confirm.
3. On the same page, turn on each agent that will use it, and pick the folders they open and save files in.

To take it back, **Stop using this computer**, on the same page. The server's page only asks: lending, its internet and each folder are confirmed in a dialog of the app's own, which names the server by its address. The folders are your computer's: every server it is lent to reaches them.

The same is in the app's own **Settings › Computer**, on the server's page, with the apps it lends and what the server ran there (**Folders, apps and history**).

You can also give it to one agent from its page (**Tools › Computer › Your computer**). You pick the agents for your own computer even if you aren't an admin of the server: an agent reaches it only when it works for you.

That's it. No port to open, no network to set up, no key to copy: the app calls the server, with the same access it already uses to open the server in its window. It works from any network (home, office, mobile) and through any router.

The computer is available while the app is open. If you quit the app, the computer sleeps or the network drops, the connector shows as disconnected on the server (with when it was last seen), and what the agent does then is your choice (below). If you have another computer connected, the agent says so, and how to give it access to that one. When the computer is back, the app calls again by itself.

## Only its internet

Many sites refuse an address that belongs to a data center, which is where a server (or Tucano Pro) lives. Measured on 2026-12-28 with 24 sites, 15 stopped the agents' browser on a Pro server; through a home connection, 12 of those opened.

**Open sites through this internet**, a switch of its own on the server's page in the app's **Settings › Computer**, lets the server's agents open sites through your computer. It works on its own: you don't have to lend the computer for it.

- **When it is used.** For every site, while the app is open. What a home connection doesn't open goes out through the server: the server's own pages (`localhost`, its network) and addresses on other ports.
- **Where the page lives.** The browser, its sign-ins and its cookies stay on the server. Your computer passes bytes along, and can't read them: the encryption is between the browser and the site.
- **What it reaches.** Public addresses, on ports 80 and 443. Never your computer, its network (the router, a printer, another machine), Tailscale, or your router by its public address. Names are looked up on your computer and the address checked is the one connected to.
- **For whom.** Only agents working for you, as with the rest of the computer. On a team, the team's own browser profile uses no one's internet.
- **What the site sees.** Your address, as if you had opened it at home. What an agent does there is done from your connection.
- **What you see.** Under the switch, how much went through and the last sites. In the agent's browser panel, **Through MacBook Pro de Eduardo**.
- **When the app closes** or the computer sleeps, the server's own connection is used until it is back. A site an agent is signed in to may notice the change of address and ask to sign in again.

It doesn't open every site: some refuse a new browser from anywhere. A proxy of your own does the same job with the computer off: **Settings › Advanced › Browser**, on any Tucano. The app tries it before saving, and uses it only on the sites that refuse, or always if you say so. A proxy that fails never falls back to the usual address.

For whoever runs the server: this line is a WebSocket at `<server address>/node/net`. Caddy needs nothing; nginx needs the usual `Upgrade` and `Connection` headers for it.

## Your computer or the server's

An agent that also has a computer on the server (its page, **Tools › Where it works**) has two places to work, and **Where to do the work** says which:

- **Your computer first**: it works there. If it isn't connected, it goes on from the server and says in its first sentence what can't be done: the server has none of your screen, sign-ins or files, and an iPhone simulator only exists on a Mac.
- **Only your computer**: if it isn't connected, it says so and stops. For your requests it doesn't get the server's computer at all.
- **On the server**: it uses your computer only when you ask.
- **It picks**: on each request.

An agent given its first lent computer starts on **Your computer first**. One that already had a lent computer before this choice existed stays on **It picks**, as it was. An admin changes it. On a team, "your computer" is the one of whoever asked; for someone who lent none, the agent works on the server.

At the start of each reply Tucano tells the agent whether the computer is connected, and if it drops in the middle, the call that fails tells it how to go on. Files aren't copied between the two: what was done on one stays there.

## Only for you

On a server with several people, your computer is yours. An agent reaches your computer only when it works for you: in a conversation of yours, a routine of yours, or when you asked in a channel. When someone else asks the same agent for something, it doesn't see your computer.

What waits for approval on your computer (a push, a risky click) only you allow: not an admin, not the Tucano's owner, not their Telegram. A team routine (a channel's) reaches no one's computer, and a lent computer can't be a routine's trigger ("when something new shows up").

On the server, someone else's computer shows with their name (e.g. "iMac · computador de Maria"). Each person lends up to 5 computers; a sixth replaces the one of theirs that has been away the longest.

## What the server gets

| Tool | What it does | How the server judges it |
|---|---|---|
| `node_bash` | Runs a command in a terminal on your computer | Like a local command: reading runs on its own; push, delete and publish follow each agent's rules. "Always allow" covers that kind of action on that computer only. Never below "write". |
| `node_read_file`, `node_list` | Reads and lists files | **Only inside the folders you lend** |
| `node_write_file`, `node_edit_file` | Writes and edits files | Only inside lent folders, and never in `.git`, `.husky`, `.envrc`, shell profiles or LaunchAgents. Never below "write". |
| `node_show_file` | Shows a file from your computer in the conversation: image, video, PDF, HTML, Markdown, CSV or text | Like reading a file: **only inside the folders you lend** and the node's working folder |
| `node_screenshot` | Takes a picture of a page as your computer sees it (`http://localhost:5173`) and shows it in the conversation | Like opening a page in the browser. Never below "write". The page opens in a separate window, without your sign-ins |
| `node_approved` | A risky click or key in the browser or an app | Judged as a browser or apps action: "Never" refuses, "Does it alone" runs, otherwise it asks. Never "always allowed". |
| `<connector>__<tool>` | The connectors turned on on your computer (Figma desktop, Premiere…) | At least the class you gave it here; a "high risk" mark set here stays on |

These are the same locks as an agent working on this computer. The terminal is a real terminal: a command reaches what you reach, and goes through the same command rules. The class floors are enforced by the server's core, not only by the screen: setting `node_bash` to "read" on the connector card doesn't let commands skip approval.

## Pictures and files in the conversation

What an agent makes on your computer (the simulator's screen, a chart, a PDF) shows under its reply, like the files from its own computer, in the app, in the browser and on the phone. The agent gets the picture too, to check it. The browser's screenshots (`browser_screenshot` with `show`) arrive the same way.

- **Where the file has to be.** In a lent folder, or in the node's working folder. The system's temporary folder isn't lent, because other programs leave their files there. A command starts in the working folder, so an agent that saves `screen.png` can show `screen.png`. The tools say so, and showing something from a temporary folder answers with that instruction.
- **How big.** Up to 6 MB per file. A PNG or JPEG over 4.5 MB, or over 8000 pixels on a side, is made smaller first. Anything still too big is refused with its size and the limit, and the computer stays connected.
- **What the server checks.** It goes by the file's content, not by the name or type the computer gave: a page named `.png` opens as plain text. HTML opens isolated, like any file an agent shows. A value from the Cofre is masked in a text file; any other file holding one isn't kept.
- **Versions.** Both the app and the server have to be up to date. With an older one on either side, these two tools don't appear and the rest works as before. On a computer already lent, they come turned on if `node_read_file` and `node_bash` are.

## Long work, and a separate copy of the project

- **Commands that take long.** An agent can leave a build or a long test run going on your computer and end its reply. The conversation shows what it is waiting for, with a **Stop** button, and the agent goes on by itself when the command ends. If your computer drops or the app closes meanwhile, the command keeps running, and the server looks at it again when the computer is back. After 12 hours it is stopped. In the list of what the server ran, each look shows as a command that names `tucano-background`.
- **A copy for each piece of work.** Before changing the code of a Git project, an agent can open a separate copy of it in the node's working folder (`copies/`), on a new branch off the latest in the repository. Your own folder stays as it is, with what you hadn't committed. Tucano deletes the copy, and the branch it made, once everything in it is in the repository's main branch. A copy with anything unsaved or not merged stays, and so does one a program is still working in. Copies need Git, and on Windows, Git Bash.

## Lent folders

The file tools only reach the folders you lend, plus the node's own working folder. Paths are really resolved, so `..` and symlinks don't escape. Some folders can't be lent, and the screen says which and why:

- `/`, your whole home folder, or anything outside it
- `~/Library`, `AppData` and any folder starting with a dot (`.ssh`, `.aws`, `.config`…)
- Tucano's own data

## What the server ran here

The **What the server ran here** list shows each call the server made on your computer, newest first: time, tool, a short summary (command, path or arguments, with secrets masked; typed text shows only as its length) and whether it worked. It stays on your computer (`<Tucano data>/node/log.jsonl`, the last 2000 calls) and only you see it.

## So nothing runs twice

If your agents now live on the server, pause this computer (the screen offers it). The agents here stop answering and running routines, and the computer stays lent.

## For whoever runs the server

- The app calls `<server address>/node/link`, a live stream like the pages' `/events`, and answers with POSTs to the same address. Caddy needs nothing. With nginx, turn off response buffering on that path as for `/events` (`proxy_buffering off`), or honor the `X-Accel-Buffering` header Tucano already sends. Set `client_max_body_size 8m` there too: nginx's default of 1 MB refuses most pictures.
- Each link signs in with a device's key (the one the app got when it connected the server). Removing the person in **People**, or that device's key, cuts their computer off at once.
- A computer keeps its id in `node-device.json`, in the app's data folder, apart from the database: deleting or restoring the data doesn't make it another computer. The file only counts on the machine it was made on. If the id is lost anyway, the server knows the computer by its device's key: the same person calling with the same key gets the same connector, with the agents' access and the rules. If the computer that had it still answers, the key is on two computers and each gets its own. The server's own token proves nothing, since any number of computers can hold it.
- The app never follows a redirect: the key and what the computer answers go only to the address the person connected. Connecting the same server again, with another link, turns lending off until the person turns it on again.
- The server can't reach the computer on its own: only the app opens the line, and only to servers it's turned on for.

## Limits

- Approvals happen on the server. The computer follows the server the person lent it to, and logs everything it runs.
- All of the server's agents share one identity on the computer: one working folder, one Chrome profile, the same sign-ins.
- Only the app's main workspace lends the computer.
