# Contributing to Tucano

Thanks for wanting to help. Tucano is a small codebase on purpose: an Electron app, a core process with SQLite, and the coding-agent CLIs people already use. This guide gets you from clone to pull request.

Development talk happens in `#contributing` on our [Discord](https://discord.gg/uQp4x7wUgT): a good place for quick questions or when you get stuck. Anything bigger than a fix still starts as an issue (see below).

## Setup

You need macOS on Apple silicon or Linux (x64 or ARM64), Node 24 or later, and at least one harness signed in (`claude auth login` is the quickest). Windows 10/11 works too, with Git for Windows installed: see [docs/windows.md](docs/windows.md).

For Arch Linux or CachyOS with Niri, see the [validation guide](docs/arch-linux.md), including the checks still needed for desktop integration.

```bash
git clone https://github.com/eduwxyz/tucano.git
cd tucano
npm install
npm run dev
```

`npm run dev` opens the app with hot reload, on its own data folder (`~/Library/Application Support/Tucano Dev`, or `%APPDATA%\Tucano Dev` on Windows), so it never touches an installed Tucano.

In another git worktree of the same clone, run `npm run setup` instead of `npm install` or `npm ci`. When some worktree already has the same packages, it clones them in a few seconds and takes almost no disk (macOS, or Linux on Btrfs or XFS); otherwise it runs `npm ci`. Don't link `node_modules` to another worktree's: an install in one empties it for all.

Handy environment variables:

| Variable | What it does |
|---|---|
| `TUCANO_DATA=<dir>` | Use another data folder (a fresh install, a copy to test against) |
| `TUCANO_FAKE_ENGINES=1` | Agents answer with a scripted fake engine: no subscription, no tokens. Comes with a sample team |
| `TUCANO_SEED=0` | With fake engines, start empty instead of with the sample team |
| `TUCANO_LOCALE=en-US` | The system language a new install starts in |

To try connectors without any account, add the demo server in **Connectors → Custom connector → Create → Local → "Fill in with the demo server"** (`scripts/demo-mcp-server.mjs`, a local task list).

## Checks

```bash
npm run typecheck
npm test
```

While you work, `npm run test:changed` runs only the tests that what you changed can reach, compared with `main` and counting what isn't committed yet (`-- --list` says which, `-- --base HEAD` leaves the commits out). It can miss one, so it doesn't replace `npm test`.

Test runs on the same computer share its cores: one alone takes nearly all of them, and each of three at once takes a few (`test/helpers/test-runs.ts`). `--maxWorkers=<n>` or `VITEST_MAX_WORKERS=<n>` picks another number.

Both must pass, and GitHub runs them (plus the build) on macOS, Linux and Windows for every pull request. Tests cover the core: the CLI stream parsers (with recorded outputs), context building, runs, limits, governance, routines, memory, the migration from the old name. A change in the core comes with a test.

To look at a screen while you work, `node scripts/ui.mjs run` keeps the built app open between commands, on temporary data ([docs/ui-driver.md](docs/ui-driver.md)).

For UI changes, attach a screenshot to the pull request. `node scripts/screens.mjs <folder>` opens the built app with Playwright on a temporary database and saves screenshots of the main screens.

## How the code is laid out

```
src/
  main/       Electron main process: the window, notifications, the agents' browsers, the system's vault, the tray (Linux, Windows)
  core/       Utility process: SQLite, harnesses, runs, the MCP gateway, connectors, memory, routines
              (platform.ts holds what differs between macOS and Linux: ask it, don't check the platform)
  renderer/   React UI, talking to the core over a MessagePort
  shared/     Types, the RPC contract and the language helper, used by all three
test/         Vitest, for the core
scripts/      Build, release, screenshots, the demo MCP server
docs/         The original design spec (in Portuguese), images
site/         The website
```

No agent work runs in the window or the main process: everything goes through the core, and the core only gives a harness the tools of the agent it is running, through a per-turn MCP URL.

## Conventions

- **Language.** Code, comments, commit messages and pull requests are in English. The app's text lives in the catalogs in `locales/` (one JSON file per language, English the source, Portuguese and English always complete): write `L('ui.pages.save')` or `L('ui.board.askedByName', { name })` from `src/shared/lang.ts`, and add the id to `locales/en.json` and `locales/pt.json`. `locales/README.md` has the format and how to add a language; `npm run i18n:migrate` turns a branch's leftover `L('Português', 'English')` calls into catalog entries, and `npm run i18n:check` checks ids, values and both catalogs. Don't call `L()` in module-level constants (they're evaluated before the language is known): call it where the text is used.
- **Text a model reads.** The same rule covers what an *agent* is given: tool descriptions and the arguments it is told to type, prompts, the curator's and the review's instructions, the guide index it carries on every message, the ids a link is built from. A model-facing string that exists in one language only is a leak, and it does not stay one: an agent in an English workspace quotes Portuguese labels into wiki pages, skills and replies. Write it through `L()`, or give it an id that has no language at all (`#abrir/connectors`, not `#abrir/conectores`; a Portuguese id stays as an alias so old messages keep working). `test/model-facing-language.test.ts` fails on a Portuguese-only string in the prompt, the guide index and the tool prose. Two things are deliberately still open and named in that test: the guide's page bodies are Portuguese (a page's title and summary are translated in `src/core/guide-i18n.ts`) and the tool argument names the agents emit are Portuguese.
- **What every model call carries.** The system prompt, the live context and the app's own tools go to the model on every call of every reply, so a sentence added there is paid for many times over. `test/context-budget.test.ts` measures them from a real run, per language and per kind of agent, against the ceilings in `test/context-budget.json`: growing past one fails until the ceiling is raised in the same pull request (say why in its description), and shrinking well under one fails until it comes down, so a saving stays saved. `TUCANO_CONTEXT_BUDGET=update npx vitest run test/context-budget.test.ts` writes the new numbers.
- **Comments** say why, not what, in plain sentences.
- **macOS, Linux and Windows.** What differs between them lives in `src/core/platform.ts` (finding and spawning CLIs, the agents' shell, stopping process trees, terminals, Chrome); the window reads the system from `snapshot.platform`. Use `path.join`/`dirname` for file paths, never `'/'` string handling, and run commands through `spawnable`/`shellCommand` rather than spawning `/bin/bash` or a bare `.cmd`.
- **Small and direct.** Prefer the simple version that works over infrastructure for cases that don't exist yet. New dependencies need a reason.
- **Commits** are small and focused, with a message in the imperative ("Add …", "Fix …").

## Pull requests

1. Open an issue first for anything bigger than a fix, so we can agree on the approach.
2. Branch from `main`, keep the change focused, and make sure typecheck and tests pass.
3. Describe what changed and how you checked it.

## Reporting bugs

Open an issue with your system and its version (macOS, or the Linux distribution and desktop), the Tucano version (**About Tucano**), the harness and model involved, and the steps to reproduce. A screenshot of the conversation, with each step expanded, helps a lot.

For security issues, see [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Helping with triage

You can help without writing code: checking whether old issues still happen, asking for missing details, finding duplicates and testing pull requests. [TRIAGE.md](TRIAGE.md) explains what each label means and when to close something.
