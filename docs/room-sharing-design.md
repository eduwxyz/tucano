# Room visibility: the open part of issue #423

This note covers the room-level design still open in #423. It adds no interface, no permission
field and no enabled feature.

## Agent visibility comes from upstream

`agentsFor(db, person, agents, keep?)` in `src/core/access-policy.ts` is the single contract for
which agents a person may use. Upstream `181531315` changed it to read visible agents from `db`
across the whole team, so a member who sees a sector can use every agent in it, including in a
DM. The filter follows the requesting person's access, not room membership.
`assertAgentVisible(db, person, agentId)` rejects an agent that person cannot see.

Room-level work passes the requesting person and candidate agents to `agentsFor` at the point of
use. Do not add per-room agent read fields, selected-reader lists or a second rule based on room
members. A room's audience must not widen the agents a person can use, and context read in one
room must not follow that person into a different conversation.

## Room-level design still open

New user-created rooms are private by default. Existing shared rooms keep their audience. DMs
remain private and cannot be shared through channel settings. A team-up derived from a private
conversation keeps its audience, including existing history and attachments.

Tuca can propose creating a private room and changing a room's human audience while discussing
its purpose. The proposal names the room and its audience. The person applies it. Widening
visibility requires a clear confirmation that existing history and files become visible to the
workspace. Tuca must not apply that change silently.

### Enforcement map before enabling private rooms

The current product treats channels as shared. Adding a private flag requires changing the
paths that rely on that assumption together; filtering the sidebar is insufficient.

| Path | Required boundary |
| --- | --- |
| `Db.conversationOwner`, `People.canSeeConversation` | Carry the channel's creator and visibility through the lightweight checks used by RPC and events. |
| Snapshots, paging, search and direct IDs | Check the room's current audience, then apply existing message-level history restrictions. Filter candidate agents with `agentsFor(db, person, agents)` for the requesting person. |
| Unread counts, notifications and push | Select recipients from the room's current audience; do not broadcast private activity to all workspace people. |
| Memory and wiki consolidation | Preserve private-room provenance in learned notes, page holds and summaries. Recheck it before publishing pending model output. |
| Activity, exports, artifacts and links | Apply the source room's visibility to derived records and files, including direct-ID requests. |
| Approvals | Preserve the existing approval-decider contract without granting access to the surrounding private transcript. Explain any required disclosure when the action is proposed. |
| Revocation | Remove cached messages, thread pages, summaries, unread counts and artifacts from connected clients. Discard responses from reads started before revocation. |
| Tuca proposals | Validate the room creator's authority at application time. Applying a group of proposals must not bypass the confirmation for sharing existing history. |

The team-up audience rules in #274 must survive integration. A private source remains private
when work moves to a team-up; a missing source must not become evidence that it was shared.
Explicitly sharing an inherited room requires the same history confirmation.

Keep user-facing creation paths unchanged until these checks are implemented together. Adding a
visibility field or a design note alone must not enable private defaults.

### Planned interface copy

| Surface | Exact English |
| --- | --- |
| Human audience label | Visibility |
| Private choice | Private |
| Workspace choice | Shared with workspace |
| Sharing confirmation title | Share #name with the workspace? |
| Sharing warning | Everyone in this workspace can read this room's history and files. |
| Confirm action | Share room |
| Cancel action | Keep private |

The confirmation warning must remain fully visible. Its privacy consequence takes precedence
over the two-line hint guideline. Measure the actual controls at 900 and 1280 CSS pixels, plus
any supported smaller layout, and verify the installed Electron renderer's scaling.

### Validation checklist

The agent-visibility half of #423 is covered by upstream `181531315`; this list tracks only the
room-level half.

- [ ] Persist and validate room visibility through the core RPC contract.
- [ ] Default every user-facing creation path to private; preserve existing shared rooms.
- [ ] Enforce visibility on snapshots, events, direct reads, artifacts, links and notification feeds.
- [ ] Invalidate existing client caches when access is revoked.
- [ ] Add room controls and Tuca proposals, including sharing confirmation.
- [ ] Test private team-up inheritance, purge/export behavior and restart persistence.
- [ ] Complete keyboard, rendered copy, screenshots and installed-runtime checks.
- [ ] Pass typecheck, the full suite and the isolated built-app flow.
