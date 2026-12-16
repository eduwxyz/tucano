# Triage guide

Triage keeps the issue and pull request lists honest: every open item is something real, with enough information for someone to act on it. You don't need to write code to help, and you don't need to decide what goes into Tucano. When something needs a product call, label it and leave the decision to the maintainer (eduwxyz).

## Commands

Triagers don't need write access to the repository. People listed in [`.github/TRIAGERS`](.github/TRIAGERS) label, close and reopen issues and pull requests by commenting. Put each command at the start of its own line, after your message:

| Command | What it does |
|---|---|
| `/label needs-info, bug` | Adds labels, separated by commas (`/label good first issue`) |
| `/unlabel needs-triage` | Removes labels |
| `/close` | Closes it (an issue as "not planned") |
| `/close fixed` | Closes an issue as completed |
| `/reopen` | Reopens it |
| `/duplicate #123` | Labels it `duplicate` and closes it in favor of #123 |

A 👍 on your comment means it worked; a 😕 comes with a reply saying what didn't. `accepted`, `later` and `wontfix` stay with the maintainer. To become a triager, ask in `#contributing` on Discord.

## Labels

**Kind** (one per item)

| Label | Use it for |
|---|---|
| `bug` | Something that worked, or should work, and doesn't |
| `enhancement` | A new feature or a change in how something works |
| `documentation` | The README, the guides, the site or text in the app |
| `accessibility` | A barrier for people with disabilities (can go together with `bug`) |
| `question` | Someone asking how to do something: answer it, or point to Discord |

**Status** (at most one)

| Label | Meaning | Who sets it |
|---|---|---|
| `needs-triage` | New, nobody has looked at it yet | Anyone |
| `needs-info` | Waiting on the author for details or steps to reproduce | Triagers |
| `needs-design` | A real request that needs a product decision before code | Triagers, so the maintainer sees it |
| `accepted` | Agreed on: a pull request is welcome | Maintainer only |
| `later` | Not now; may come back later | Maintainer only |
| `wontfix` | Won't be done | Maintainer only |
| `stale` | No activity for a while; closes soon unless someone picks it up | Triagers |

**Helpers**

| Label | Meaning |
|---|---|
| `good first issue` | Small, well described, with a clear place to start in the code |
| `help wanted` | Accepted, and nobody on the team is working on it |
| `duplicate` | Already reported: link the original when closing |
| `invalid` | Not a Tucano problem (an issue in a harness CLI, the operating system, or spam) |

## Issues

Work from the oldest. For each one:

1. **Is it still real?** Try it on the latest release. If it no longer happens, say so, mention the version you tried, and close it.
2. **Is it a duplicate?** Search open and closed issues. If it is, link the original, label it `duplicate` and close it.
3. **Is there enough to act on?** A bug needs the system and its version, the Tucano version, the harness and model, and the steps to reproduce (see [Reporting bugs](CONTRIBUTING.md#reporting-bugs)). If anything is missing, ask for it and add `needs-info`.
4. **Label it** with its kind, and with `needs-design` if it needs a product decision. Remove `needs-triage`.

## When to close

Close, with a short comment that says why:

- a duplicate, with a link to the original;
- `needs-info` with no answer for 14 days ("Closing for now since we couldn't reproduce it. Reply with the details and we'll reopen.");
- it no longer happens on the latest release;
- it was fixed: link the pull request or the release;
- `invalid` items.

Don't close:

- anything labeled `accepted`, `needs-design` or `later`;
- a feature request because you disagree with it: label it `needs-design` instead;
- security reports: ask the author to use [private vulnerability reporting](SECURITY.md) and tell the maintainer, without repeating the details in public.

Only the maintainer closes with `wontfix`.

## Pull requests

- **Stale:** no activity from the author for 30 days. Comment asking whether it still applies and whether it can be rebased on `main`, and add `stale`. With no answer after 14 more days, close it with a thank-you; it can always be reopened.
- **Conflicts:** if a pull request no longer merges cleanly, ask the author to rebase. Don't push to someone else's branch.
- **Superseded:** if another merged change already did the same thing, link it and close.
- **Linked issue:** a pull request for anything bigger than a fix should point to an issue. If it doesn't, ask for one, or label it `needs-design`.
- Leave alone pull requests the maintainer is already reviewing, and drafts.

## Testing a pull request

Testing someone's change on your own machine is one of the most useful reviews:

```bash
gh pr checkout <number>
npm install
npm run typecheck && npm test
TUCANO_FAKE_ENGINES=1 npm run dev   # no subscription needed
```

Then leave a comment with your system, what you tried and what happened, with a screenshot when it's about the interface. "Works on Linux (Fedora 41, GNOME): created an agent, sent a message, the new button showed up and did X" is worth more than an approval with no details.

## Tone

Thank people for reporting, even when the answer is no. Say why you're closing or asking, link what you're referring to, and keep it short. When unsure, ask in `#contributing` on [Discord](https://discord.gg/uQp4x7wUgT).
