# Looking at the app from a script

`scripts/ui.mjs` keeps the built app open between commands. The first one opens it (a server of its
own and a headless Chromium); every one after that runs in the page that is already there, so a look
at a screen costs what the click costs.

```bash
npm run build
node scripts/ui.mjs run <<'E'
await page.getByRole('button', { name: /Lia/ }).first().click()
await page.getByPlaceholder(/Message/).fill('hello')
await page.keyboard.press('Enter')
await still()
await shot('lia')
E
node scripts/ui.mjs see     # what is on the screen now: its text and its controls
node scripts/ui.mjs stop
```

The page stays where a run left it: the next one starts from that screen.

## What a run has

| Name | What it is |
| --- | --- |
| `page`, `context` | Playwright's, with a 5 second limit per action |
| `shot(name, selector?)` | Writes a PNG and prints its path. `--out <dir>` says where |
| `still()` | Waits until nothing moves, changes or answers. Use it instead of `waitForTimeout` |
| `see()` | The screen as text, the same as the `see` command |
| `app` | `{ url, token, data, browser }`: open a second person's window, or read the database folder |

What the code logs or returns is printed. So are the page's errors.

When a line fails, the run ends there with exit code 1, and prints what failed, a picture and the text
of the screen, so the next try can use a name that exists.

## What it opens

Temporary data, the sample team, fake engines, no account and no telemetry (unless
`TUCANO_TELEMETRY_URL` points at a capture server on this computer), on a port of its own. It
never touches an installed Tucano. Each checkout has its own app, so two worktrees don't share one.

`--size 390x844`, `--locale pt-BR` and `--seed 0` (start empty) count when it opens: `stop` it first to
change them.

After `npm run build`, the next command loads the new build by itself, and starts the server again when
its side changed. The data stays.

It closes itself, and deletes its data, after 15 minutes without a command.

## When to use something else

- A story kept in the repository, with frames and measures: [the screenshot harness](screens-harness.md).
- What only exists in the desktop window (the tray, menus, the agents' browser): the harness too, since
  it opens Electron.
