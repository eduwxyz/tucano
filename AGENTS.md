# Working on Tucano as a coding agent

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the checks, how the code is laid out and the conventions. This page is only about not waiting. In five weeks of sessions here, 44% of the time went to waiting for tools, and more than half of what this repository's commands took was three things: opening the app to look at a screen, running every test, and sleeping.

| To | Use | Not |
| --- | --- | --- |
| Look at a screen, or click through one | `node scripts/ui.mjs` ([docs/ui-driver.md](docs/ui-driver.md)): the app stays open between commands | A Playwright script of your own that opens the app each time |
| Check what you just changed | `npm run test:changed`, or `npx vitest run test/<file>` | `npm test` after every edit |
| Check everything, once, before the pull request | `npm run typecheck`, `npm test` | Running it again to read an error: failures are in `last-test-failures.log` |
| Start a new worktree | `npm run setup` | `npm ci` |

**Waiting for something:** wait for the thing itself, not for a number of seconds, and give it an end. This goes on as soon as the server answers, and gives up after 30 s, where `sleep 10` always takes ten:

```bash
for i in $(seq 150); do curl -s localhost:7337 >/dev/null && break; sleep 0.2; done
```

In Playwright that is `expect(...)` or `locator.waitFor()`, never `waitForTimeout`.

**Waiting for CI:** `gh pr checks <number> --watch --fail-fast`, in the background if you can run it there, and go on with something else.

**Searching:** inside the repository (`git grep`, `rg`). A search through the home folder doesn't finish in the two minutes a command usually gets.

**Several commands that don't depend on each other** go in one message, or in one command.
