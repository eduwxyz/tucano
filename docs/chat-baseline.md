# Chat opening baseline on SQLite

This baseline records what each person receives when the chat opens on the current SQLite storage, how many queries that opening runs, and how long it takes. A new storage backend can be compared against it with the same scenario and the same API calls.

Everything runs in throwaway installs with fictional people, agents and messages. Nothing reads or writes an existing data folder.

## Run it

Use Node.js 24 from the repository root, after `npm ci`. Nothing else needs to be installed or configured globally.

```sh
# What each person sees, privacy, the history limit, paging and the data inventory
npx vitest run test/chat-baseline.test.ts

# Queries and latency at 100 and 1,000 conversations
node scripts/chat-baseline.mjs
```

The script takes optional arguments: `node scripts/chat-baseline.mjs [samples] [warm-up] [conversations...]`. The defaults are 20 samples, 5 warm-up openings and installs of 100 and 1,000 conversations. It runs `test/chat-baseline-measure.test.ts` once per size and prints the environment, a results table and the statements that ran 10 times or more in one opening. The measurement file also runs in `npm test` with 100 conversations, 2 warm-up openings and 5 samples. It asserts that each opening runs the same number of queries every time and never asserts a time limit.

Each run creates its install in the test run's temporary folder, which Vitest removes when it ends. The script keeps its result files in a temporary folder of its own and removes it too.

## What the tests use

`test/helpers/chat-baseline.ts` builds the install:

1. Before the core starts, the real `Db` class writes the owner's settings, two agents (`scribe` and `planner`), the open channel `#general`, the owner's DM with `scribe`, and what the owner said there while alone.
2. The real core starts in server mode with fake engines. The owner names themself, then creates 3 invites through `createInvite`. The admin and 2 members come in through the `join` message, as the server's invite page sends it. The first invite sets the history limit.
3. Through the API, the owner creates the closed channel `#ops` with the member. The member creates the closed channel `#project-x` with the admin, opens a conversation with the peer (`openPair`) and opens a DM with `scribe`. The peer also opens a DM with `scribe`. The owner creates the routine "Daily digest" in `#general`.
4. A second connection to the same database writes the history after the invite at fixed offsets from it. Each message goes through `Db.saveMessage` and then `Db.recordActivity`, which records unread marks the way the core does when nobody has the conversation open.
5. The admin marks `#general` as read and the member marks the conversation with the peer as read, through `markRead`.

An opening connects as the person and calls `snapshot`. The test wraps the statement methods and `exec` in `node:sqlite`. Each opening has its own `AsyncLocalStorage` context. This counts queries across all databases the opening touches and excludes unrelated work, including scheduled routines and concurrent openings. The core itself is unchanged.

The language is fixed to English and every time is an offset from the install's own history limit. The results don't depend on the machine's language or time zone.

## The scenario

| Person | Role | Name |
| --- | --- | --- |
| owner | owner | Owen |
| admin | admin | Ada |
| member | member | Mia |
| peer | member | Pat |

| Conversation | Who reads it | Content |
| --- | --- | --- |
| `#general` | everyone | 3 messages from before the first invite. Then a reply to one of them, an old thread whose newest reply is also the channel's newest message, a routine's request and its reply, and 110 numbered messages. The 110 messages include 2 pairs that share a millisecond, one of them across the edge of the first page. |
| `dm:owner/scribe` | owner | 2 messages from before the invite, 1 after |
| `#ops` | owner, member | 2 messages |
| `#project-x` | member, admin | 2 messages and a reply from `planner`. The owner is outside. |
| `pair:member/peer` | member, peer | 4 messages, 2 of them in the same millisecond. The owner and the admin are outside. |
| `dm:member/scribe`, `dm:peer/scribe` | that person | a request and the reply |

Conversations and unread counts at the opening:

| Person | Conversations, with unread |
| --- | --- |
| owner | `#general` 89, `dm:owner/scribe` 1, `#ops` 1 |
| admin | `#general` 0, `#project-x` 1 |
| member | `#general` 86, `#ops` 1, `#project-x` 2, `pair:member/peer` 0, `dm:member/scribe` 1 |
| peer | `#general` 87, `pair:member/peer` 1, `dm:peer/scribe` 1 |

A message counts as unread for each reader except its writer. A finished agent reply counts only when nothing in that conversation was unread yet. The scribe's reply in `#general` from before the invite counts for the owner, who was the only reader then.

`test/fixtures/chat-baseline/views.json` holds the full opening of each person, without ids or times. It lists conversations, unread counts, whether an older page is offered, messages in order with their threads, routines, agents and people. A test fails when an opening differs from it. Repeating the scenario gives the same file.

### What the tests check

- **Access.** Each person's opening holds only the conversations they may read and only their messages. The texts of every closed channel, conversation between 2 people and DM are absent from everyone else's opening. The owner and the admin can't page, open a thread in, mark as read or write to the conversation between the member and the peer. A message sent there afterwards reaches the member, but neither the owner nor the admin receives the event or sees it in their next opening.
- **History limit.** In `#general`, only the owner gets the 3 messages from before the first invite. Everyone else gets one line in their place. That includes paging back with `olderMessages` and opening the thread through `threadMessages`. A reply written after the invite in a thread from before it still reaches everyone.
- **Ties.** The first page of `#general` holds the newest 100 messages outside threads, plus the one that shares a millisecond with the oldest of them. The next page, from the snapshot's `since`, continues without repeats or gaps.
- **Old thread with a recent reply, and routines.** The opening brings the old thread with both replies and the routine's request with its reply, though all are older than the first page.
- **Agents.** Everyone sees both agents, since nobody has restricted access in this scenario.

## Where an install keeps its data

`test/fixtures/chat-baseline/inventory.json` records the data folder after the scenario: each database with the row count of every table that has rows, and each other file or folder.

| Location | What it holds | In the scenario |
| --- | --- | --- |
| `tucano.db` | The main database: people, invites, person keys (signed-in devices), settings and personal preferences, agents, conversations, people of closed channels, agents of each conversation, messages, notifications, unread marks per person, read state, routines, activity log and metadata such as the history limit (`heritageAt`). It also holds approvals, memories, artifacts and mini-apps. | 15 tables with rows, 136 messages and 272 unread marks |
| `docs.db` and `documents/` | Documents: the files live in folders, with `docs.db` as their search index | the default folder and its index |
| `wiki/` and `wiki.db` | The wiki: Markdown pages in the folder, with `wiki.db` as their index | the starting pages |
| `whatsapp.db` | WhatsApp numbers, chats, access and messages | not created: with fake engines WhatsApp doesn't start |
| `artifacts/`, `uploads/` | Files agents showed and files people attached | not created |
| `backups/` | A copy of `tucano.db` made once a day (7 kept) | the first copy |
| `engines.json`, `gateway.json`, `usage-running`, `codex-home/` | The last check of the agent harnesses, gateway settings, a mark for an unclean exit and a harness's home | present |

## Results

Measured with `node scripts/chat-baseline.mjs` using 20 samples after 5 warm-up openings per person. The owner and the member alternate who opens first. Timing starts at connection and ends when the snapshot arrives inside the core process. It excludes HTTP, server-sent events and rendering.

Version 0.7.1 with this baseline, Node.js 24.22.3, SQLite 3.54.1, macOS (Darwin 25.6.0) on arm64 with 18 cores and 64 GiB.

| Conversations | Messages | Person | Conversations seen | Messages in the opening | Queries | Samples | Median ms | P95 ms |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 507 | owner | 73 | 393 | 254 | 20 | 3.42 | 4.31 |
| 100 | 507 | member | 75 | 399 | 666 | 20 | 4.20 | 4.60 |
| 1,000 | 4,107 | owner | 748 | 3,093 | 2,054 | 20 | 59.49 | 64.32 |
| 1,000 | 4,107 | member | 750 | 3,099 | 5,166 | 20 | 64.23 | 72.32 |

The table shows the first of three runs. The query counts matched across all three. At 1,000 conversations, median latency ranged from 59.49 to 70.68 ms for the owner and from 64.23 to 73.41 ms for the member. Compare latency only between runs on the same machine under the same load.

### What grows with the install

- **2 queries per conversation in the install.** `openingMessages` reads the latest page and the active threads of every conversation before the person's access is applied. A member pays for conversations they can't see.
- **History checks for everyone except the owner.** `People.visibleAt` reads the history limit for each message it checks. The same SQL statement also reads other metadata. The member's opening ran `SELECT value FROM meta WHERE key = ?` 408 times for 399 messages and 3,108 times for 3,099 messages. Both sizes had nine more reads than messages in the snapshot.
- **Every routine run.** The opening brings every routine request ever made, with its reply, so it grows with each run.

## Known gaps

Two tests assert the current behavior. Each one names what is missing and what is kept. A fix should change those tests to the behavior described below.

1. **Only the owner keeps the older page marker.** A recent reply brings a thread from before the first invitation into the opening. When the core removes the original message from the snapshot for the admin and both members, it also drops the `since` marker for `#general`. All three can read `general 001` through `general 009` by calling `olderMessages` directly. They should also be able to scroll back to these messages without seeing any history from before the invitation.
2. **Paging skips a message tied with a page's edge.** `olderMessages` ends a page at its 100th message outside threads, and the next page starts strictly before that millisecond. One of `general 010` and `general 011` goes missing. The query orders by time alone, so the test accepts either as the missing message. The opening and subsequent pages should each preserve ties so every message appears once.

## Limits

- The measurement runs the core in the test's process, as `test/helpers/core.ts` does. It doesn't cover the HTTP server, authentication or event streams.
- History after the invite is written straight to the database at fixed times instead of through `sendMessage`. That way the timing and ties are exact and no agent run is needed. The one message sent through `sendMessage` checks how events reach people.
- The scenario has no person with restricted access (`PersonAccess`), no removed or suspended person and no artifacts, approvals or memories.
- Latency depends on the machine. Compare results only between runs on the same machine.
