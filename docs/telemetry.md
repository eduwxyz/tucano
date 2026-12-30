# Usage data (telemetry)

Tucano can send how it is used to the people who make it, without saying by whom, so they can see how many people
use it, whether they come back, the path they take (screens and buttons, in order) and where they stop or seem lost,
which harnesses and models are used and on what kind of computer, how long
agent turns take, and which kinds of errors show up. It is **opt-in** (except on Tucano Pro, see below),
carries **nothing anyone wrote or named**, and can be turned off at any time.

This is not the same as [traces](../src/core/telemetry.ts) (OpenTelemetry), which go only to an endpoint the
person running Tucano configures.

The code: `src/core/usage-telemetry.ts` (consent, queue, transport), `src/shared/usage-telemetry.ts` (the
events and what each may carry), with the events emitted from `src/core/index.ts`, `src/core/runs.ts`,
`src/core/routines.ts` and the introduction (`src/renderer/src/usage-onboarding.ts`).

## Who sends it

The **core** sends it: the desktop's core for a desktop Tucano, the server for a server. Windows (the desktop
app, a browser, the phone) never send usage data themselves, so:

- the same person on the desktop and the phone counts once (the host emits their events), and
- a desktop app connected to someone else's server sends nothing of its own for that server.

The exception is what only a window sees, which it hands to its core (the `trackUsage` call), never anywhere else:
the introduction's screens, kept in memory until it ends with a yes, and how the app is moved around in
(`src/renderer/src/usage.ts`), every 10 seconds. The core checks them against the same lists as everything else
and accepts only `onboarding_step`, `onboarding_completed`, `screen_viewed`, `window_closed`, `feature_used`, `change_asked`,
`lost_signal`, `screen_opened`, `window_opened`, `control_used` and `display_daily` that way. Each comes with how long ago it
happened, so its time is when it was done and not when it was handed over, and no two of a window's have the same: sorted by
time, they are in the order they happened. (Before 0.9.3 they all took the time of the batch, and their order was lost.)
A window hands over 240 events a minute at most.

## Where it goes

`POST https://dados.pro.tucano.sh/api/track`, Tucano's own [OpenPanel](https://openpanel.dev) (v2.3.0),
self-hosted on a server in Brazil. One event per request, in OpenPanel's track shape:

```json
{ "type": "track", "payload": { "name": "turn_completed", "profileId": "<person's usage id>", "properties": { "...": "..." } } }
```

with the headers `openpanel-client-id` (the project's id), `openpanel-client-secret` and
`user-agent: Tucano/<version> (<os>)`. The secret is a **write-only** key: it can add events and read nothing,
and it ships in the app on purpose, like any analytics key. It is never in the repository: the build takes
it from `TUCANO_TELEMETRY_SECRET` (`electron.vite.config.ts`; the release workflows and the Docker image pass
it in). A build without it sends nothing.

OpenPanel works out the country, region and city from the IP address when an event arrives; the IP itself is
not stored. Tucano never sends an IP (OpenPanel's `__ip`) and adds only `__timestamp`, the time the event
happened, since events are sent in batches. Events are deleted on their own after 2 years (a TTL on
OpenPanel's events table).

Events are queued in memory and sent every 30 seconds, and when the app quits (it waits for them one second
at most, never more). The queue keeps the newest 2,000. A request that fails is tried once more, then dropped.
Nothing is ever written to disk, nothing waits on it, and a failure never reaches a person.

## Consent

One setting per Tucano, `telemetry` (the core's settings), changed by the **owner** in Settings › General
("Ajudar a melhorar o Tucano", next to Surveys), or in Leve's Settings.

| Situation | Result |
|---|---|
| A new install | The introduction's last screen asks, with the box **checked**. Finishing saves `true` or `false`. |
| Before that answer | Events are kept in memory (400 at most, and as many from the introduction's window) and sent only on a yes; a no throws them away. |
| An install with it **off**, whether its owner was never asked or said no in an earlier version | **Off.** A few seconds after the app opens (never during the introduction or over another window), a card in the corner invites the owner once, with what goes and what never does: "Ligar" saves `true`; "Agora não" saves only `telemetryInvited`, which says nothing about consent, so it stays off and isn't asked again. Whoever answers in the introduction or with the switch from now on isn't invited. |
| Introduction closed before its last screen | Nothing was asked: what was kept is thrown away, and it stays off. |
| On, by a yes to the first terms (below) | It goes on sending what that yes covered, and no more. The card asks once about the rest: "Pode ver" saves `telemetryTerms` `2`; "Só os números" saves only `telemetryTermsAsked`, and leaves it as it was. Settings has the same choice, whenever they want it. |
| `TUCANO_TELEMETRY_DEFAULT=on` (Tucano Pro), no setting | **On**, under the first terms, with notice in the plan's terms; the owner can turn it off. |
| `DO_NOT_TRACK=1` or `true`, or `TUCANO_TELEMETRY=off` | **Off**, whatever is saved. Settings shows the switch off and disabled, with the reason. |
| A saved value that isn't `true` or `false` | **Off.** |
| Turned off | One last `telemetry_disabled` event, then nothing. |
| Turned on again | A fresh install id and fresh person ids: nothing ties it to before. |

### What the yes was to

`telemetryTerms` says what the owner was told when they said yes, and every event says it as `schema`:

| Terms | Goes |
|---|---|
| `1` (unset): until 0.9.2, and Tucano Pro by its plan's terms | The events in the first table below |
| `2`: from 0.9.3 | Also the second table: the path itself, the computer, and the models' names |

What came with the second terms is dropped in `cleanUsageEvent` for an install under the first, whoever tries to send it.
Anything new that people weren't told about needs terms of its own: raise `USAGE_TERMS`, say it in the introduction, in the
card and in Settings (`UsageSetting.tsx`), here and in `site/privacidade.html`, and put it behind the new number.

Development and unpackaged builds send nothing, and neither do test runs with fake engines, unless
`TUCANO_TELEMETRY_URL` points at a loopback address (below).

## Identity

- `install_id`: a random UUID per Tucano (each core's database, `meta` table), sent on every event. Each
  desktop workspace has its own core and so its own id.
- A person's usage id: a random UUID per person, in its own table (`telemetry_people`), made the first time
  it's needed. It is not derived from anything of theirs (email, name, internal id), no RPC returns it, and it
  is used only as OpenPanel's `profileId`. On a desktop the person is the owner. Events a person triggers carry
  it; system events (routine runs, the daily inventory, an update) carry none.
- Both are replaced when the data is turned back on. A person's id is deleted when they are purged; a duplicated
  workspace starts with none.
- `session` (terms 2): a random UUID per visit, only in memory. A visit ends after 30 minutes without the person doing
  anything; a reply that ends by itself keeps none going. On what a window hands over and on what the core sees of that
  person alike, so a click and what came of it are in the same visit.

## The events

Every event carries `install_id`, `surface` (`desktop`, `server`, or `pro` on a server with
`TUCANO_TELEMETRY_DEFAULT=on`), `app_version`, `os` (`mac`, `windows`, `linux`) and `schema` (the terms: `1` or `2`).

Every property is checked as the event leaves (`cleanUsageEvent`): a value from a closed list, a whole number
that is finite, not negative and within a bound, a version like `0.3.9`, or a yes/no. Anything else, and any
property not listed for its event, is dropped. A model outside the app's own catalog (`sonnet`, `opus`,
`fable`, `haiku`, `gpt-5.6-luna`, `gpt-5.6-terra`, `gpt-5.6-sol`) is sent as `custom`; a connector outside the
catalog as `custom`.

### Under any terms

| Event | Sent by | When | Properties |
|---|---|---|---|
| `app_opened` | core | A person's window or phone connects, at most once per person per local day | `client` (desktop, web, ios, android, unknown), `mode` (leve, completo), `lang`, `theme` (system, light, dark), `skin` (the look: mata, praia, ipe, sertao, serra, cidade, olinda, papel; only in completo) |
| `skin_chosen` | core | A person picks another look in Settings › Appearance. A new install already starts in one, so this tells a choice from the default | `skin` |
| `person_action` | core | A person sends a message (from the app, Telegram or a harness over MCP), decides an approval, or answers a question. This is what "active" means | `kind` (message, approval, answer), `where` (dm, channel, thread, telegram, other; `whatsapp` and `phone` are reserved), `attachment_kinds` (image, document, spreadsheet, zip, audio, other) |
| `onboarding_step` | window → core | Each introduction screen seen and left, sent only on a yes at the end | `step` (welcome, ai, goal, agent, adjust, manual, view), `action` (viewed, next, back; `skipped` reserved), `flow` (leve, completo: what the person picked at the end) |
| `onboarding_completed` | window → core | The introduction ends with a yes | `flow`, `engine` (the first agent's harness, or none) |
| `engine_connected` | core | A harness becomes signed in, or the introduction's setup fails or is cancelled | `engine`, `method` (subscription, api_key, oauth, none), `result` (ok, failed, cancelled) |
| `agent_created` | core | An agent is made | `engine`, `model`, `computer` (none, linux, mac), `source` (tuca, manual, import; `store` and `template` reserved) |
| `turn_completed` | core | Each agent reply ends | `engine`, `model`, `effort` (low, medium, high, xhigh, none), `origin` (person, routine, agent, webhook, other), `status` (done, error, stopped), `duration_ms`, `first_output_ms`, `queue_ms`, `start_ms`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `tool_calls`, `compacted`, `helpers` |
| `work_done` | core | A longer piece of work, the kind that gets a card of its own, comes to rest: done, stopped or failed. Taken up again, it counts again | `status` (done, error, stopped), `duration_ms` (the work itself), `waited_ms` (waiting on the person), `agents`, `subjects` (the things asked in it, when they were told apart; 0 otherwise), `stages`, `files`, `lines` (in and out), `pictures`, `left_running` (commands left running), `copies` (separate copies of a project) |
| `routine_run` | core | A routine run ends | `trigger` (schedule, webhook, manual, event), `status` (done, error, stopped), `duration_ms` |
| `bot_check` | core | An agent's browser meets a site checking for robots | `kind` (challenge: a page that is only the check; blocked: a refusal; captcha: one on a page), `vendor` (turnstile, recaptcha, hcaptcha, arkose, datadome, perimeterx, geetest, other), `result` (passed: by itself or in a real window; ticked; solved: its puzzle; stuck), `window` (whether the browser was in a real window), `exit` (direct; home: through the person's own computer; proxy: through a proxy of theirs). Never the site, nor any address |
| `connector_added` | core | A connector is added | `type` (a catalog id, or custom), `result` (ok, failed) |
| `error_shown` | core | A reply fails, or a call from a window is refused | `area` (turn, action, connector, engine), `code` (see below), `action` (what was being done, as in `action_done`) |
| `action_done` | core | A person does something that has no event of its own: saves a routine, archives a thread, adds a memory. The same action again within a minute counts once | `action` (the name of the app's own call, such as `saveRoutine`; the list is `USAGE_ACTIONS`) |
| `setting_changed` | core | A person changes a setting | `setting` (which one, such as `quietHours`; never to what; the list is `USAGE_SETTINGS`) |
| `screen_viewed` | window → core | A person leaves a screen | `screen` and `from` (a kind of place, such as `chat_channel` or `wiki_map`, never which one; the list is `SCREENS`), `door` (sidebar, account_menu, notices, search, tabs, link, window, toast, back, keyboard, auto), `seconds` (while the window was being used), `used` (whether anything was pressed or typed there), `mode` (leve, completo) |
| `window_closed` | window → core | A window over the app closes, or the panel of a piece of work (`work`) or of a picture (`picture`) beside the conversation | `window` (the list is `WINDOWS`), `screen`, `seconds`, `used` (whether its main button, a switch or a field was used) |
| `feature_used` | window → core | A button that calls nothing in the core is pressed: the bell, the search, trying a look on | `feature` (the list is `FEATURES`), `screen` |
| `change_asked` | window → core | A person sends what they wrote on a line of code or on a spot of a picture | `on` (code, picture), `notes` (how many went together), `files` (how many files they were in, for code) |
| `lost_signal` | window → core | Someone seems not to find what they want (below) | `sign`, `screen` |
| `inventory_daily` | core | Once per local day | `agents`, `channels`, `routines_enabled`, `connectors`, `skills`, `people`, `workspaces`, `mode` |
| `app_updated` | core | The first start of a new version | `from_version`, `to_version` |
| `unclean_exit` | core | A start after a run that didn't end with a clean quit (a marker file in the data folder) | none |
| `telemetry_disabled` | core | The data is turned off | none |

### Under the second terms

| Event | Sent by | When | Properties |
|---|---|---|---|
| `session_started` | core | A visit starts, with the first thing the person does in it | `client`, `mode`, `lang`, `theme`, `skin`, as in `app_opened` |
| `screen_opened` | window → core | A person gets to a screen | `screen`, `from`, `door`, `mode`, as in `screen_viewed` (which tells the same visit to a screen on leaving it) |
| `panel` | core | What came of a panel from tucano.sh ([panels.md](panels.md)) | `panel` (the name it was given there), `step` (the step's), `what` (shown, answered, button, finished, closed). Never the answer, which goes to tucano.sh only when someone gives one |
| `window_opened` | window → core | A window over the app opens, or a panel or card that counts as one | `window`, `screen` |
| `control_used` | window → core | A person uses a control: presses it, picks from it, or types in it (once each time they go into it) | `control` (its name in the code, below), `of` (for one shared by many screens, such as a switch: where it is), `how` (press, keyboard, choose, type), `screen`, `window` (the one it is in), `step` (in the introduction) |
| `agent_first_reply` | core | A new agent answers for the first time, or fails to before it ever did | `engine`, `model`, `model_name`, `status`, `source`, as in `agent_created`, and `since_ms` (since it was made). Which agent never goes |
| `computer_daily` | core | Once per local day | `os_version` (26.3, 11), `arch` (arm64, x64), `chip` (what it is sold as: `Apple M2 Pro`, `Intel Core i7-1260P`, or `other`), `cores`, `memory_gb` |
| `display_daily` | window → core | Once per person per local day | `client`, `width`, `height`, `scale` (percent), `card` (`NVIDIA RTX 5060`, `Apple M2 Pro`, `software`, or `other`), `touch` |

and `model_name` on `agent_created` and `turn_completed`, and `session` on every event of a person.

**`control`** is where a control is and what it says, from the code: `Skills.newSkill`, `Pages.AgentPage.patch_effort`. The build
writes it on the control (`data-ui`, by `scripts/lib/usage-controls.mjs`) from its file, its component and the id of its message in
`locales/`, or else the call it makes. Nobody has to name a new button. What is written on the screen is never read, and the core
sends only names on the list of that build. A name can change when its code does.

**`model_name`** is the name typed or listed, less what isn't from a published model (`src/shared/usage-model.ts`). Word by word, only
known makers, families, kinds, sizes and dates get through; from the first word that is none, the rest is a star:

| Typed | Leaves as |
|---|---|
| `anthropic/claude-sonnet-4.5` | `anthropic/claude-sonnet-4.5` |
| `qwen3-coder:30b` | `qwen3-coder:30b` |
| `acme/llama-3-juridico` | `llama-3-*` |
| `ft:gpt-4o:acme:contratos:8xYz` | `gpt-4o-*` |
| `/Users/ana/modelos/qwen3-coder-30b.gguf` | `qwen3-coder-30b-*` |
| `https://ia.acme.com.br/v1/gpt-4o` | `gpt-4o-*` |
| `modelo-da-empresa` | `other` |

`turn_completed` in detail: `duration_ms` is the reply's run, start to end; `first_output_ms`, from its start
to the first text it wrote; `queue_ms`, from the person's message to the reply starting (first tries only);
`start_ms`, from starting the harness to its first event; tokens come from the reply's receipt
(`cache_write_tokens` only when a harness reports it, which none does today); `tool_calls` counts its tool
steps and web searches; `compacted` says the harness summed the conversation up during it; `helpers`, that it
opened helpers of its own (Claude Code's subagents). A reply a person asked for carries their usage id.

`error_shown` codes, from `errorKind` in `src/shared/errors.ts` and the app's own stops: `auth`, `quota`,
`offline`, `timeout`, `service_down`, `busy`, `missing_command`, `permission`, `not_found`, `disk_full`,
`network`, `refused` (a refusal written for people, such as a name already taken), `limit` (the agent's
monthly limit), `loop`, `stalled`, `computer`, `unexpected`.

The lists of `action`, `setting`, `screen`, `door`, `window`, `feature` and `sign` are in
`src/shared/usage-actions.ts`. A new call to the core has to say there whether it counts, or the app doesn't compile.

## Reading the path, and the funnels

`scripts/usage-report.mjs` makes one page of it: the funnel from the introduction to coming back, the one of making an agent
(opened, touched, made, answered), the path of an install step by step in the words of the app's own buttons, and models, looks and
computers. In Portuguese. It only reads:

```bash
TUCANO_USAGE_SQL='<a command that takes a ClickHouse query on stdin>' node scripts/usage-report.mjs --without <own install ids> --out funil.html
```

`screen_viewed` with `screen` `agent_new` counts the screen that makes an agent only from 0.9.3 on; before, most of it was told as `chat_tuca`.

## Counting a card or a window of one's own

Shown, pressed and closed come from one call. Add its name to `WINDOWS` (`usage-actions.ts`), then:

```ts
useEffect(() => {
  const closed = openedWindow('pro_offer') // window_opened
  return () => closed(used.current) // window_closed, with how long it stayed and whether it was used
}, [])
```

What is pressed in it is in `control_used` by itself, with `window` `pro_offer`. `window_opened` and `control_used` go only under the second
terms, `window_closed` under both; a button marked `data-use` is counted under both too.

## Reading whether people get lost

`lost_signal` is told at most once every two minutes per sign:

| `sign` | What happened |
|---|---|
| `wandering` | Four screens in twenty seconds, without doing anything on any of them |
| `back_and_forth` | The same screen for the third time in a minute (conversations don't count) |
| `dead_clicks` | Four clicks in the same place on something that answers nothing |
| `search_nothing` | The search closed with something typed that matched nothing |
| `search_left` | The search closed with something typed and results on screen, none picked |

And from the other events:

- **A screen that doesn't deliver:** `screen_viewed` with `used` false and few `seconds`, by `screen`.
- **A door nobody finds:** `screen_viewed` by `door`. A screen reached mostly by `search` is hard to find in the sidebar.
- **A window that scares:** `window_closed` with `used` false, by `window`.
- **What breaks on the way:** `error_shown` by `action`.
- **What goes unused:** what is missing from `feature_used`, `action_done` and `setting_changed`.
- **The looks:** `window_closed` with `window` `looks`, then `look_try`, `look_keep`, `look_later` and `look_settings`
  in `feature_used`, and `skin_chosen`.

## Reading whether the work's card is used

`work_done` is how many there were, and the rest is what people did with them:

- **Opened while it worked:** `work_card` in `feature_used`. **Opened once it was over:** `work_how`.
- **Worth opening:** `window_closed` with `window` `work`: `seconds`, and `used` for whether anything in it was pressed.
- **Several things asked at once:** `subjects` in `work_done`; `work_subject` (one of them opened), `work_piece` and
  `work_subject_next` inside it.
- **What they look for in it:** `work_stage`, `work_lane`, `work_file`, `work_steps`, `work_picture`, `work_answer`.
- **Pointing at the code:** `code_file` (a file opened), `code_line` (a line pressed), then `change_asked` with `on` `code`.
  Pressed and never sent is a gap to look at: `note_remove` is a note given up, `notes_left` one written and left unsent.
- **Pointing at a picture:** `picture_open`, `picture_spot`, then `change_asked` with `on` `picture`; `picture_compare`,
  `picture_version` and `picture_restore` for the versions, `picture_choose` for picking one of several.
- **Work left running, and work in a copy:** `left_running` and `copies` in `work_done`; `stopBackground` in `action_done`.

The iPhone and Android apps tell none of this: only the desktop app and the browser do.

## Never sent

What anyone wrote (messages, prompts, answers, instructions, what was typed in any field), what is written on a button
or a screen, any name a person gave (agents, channels,
routines, skills, connectors, custom MCP servers, files, people, the workspace, the computer), the part of a model's name that isn't
a published model's, file paths, URLs, commands,
raw error text, emails, phone numbers, IP addresses, internal ids (agents, conversations, messages, people),
tokens and keys. `test/usage-telemetry-core.test.ts` runs the real core against a capture server with a marker
in an agent's name, a channel's, a routine's, a connector's, a message, a setting and a file name, and fails if any
request carries it or an internal id.

## Environment variables

| Variable | Effect |
|---|---|
| `TUCANO_TELEMETRY_SECRET` | At **build** time: the write-only key put in the build. Without it, nothing is ever sent. |
| `TUCANO_TELEMETRY_DEFAULT=on` | On a server: on unless the owner turned it off (Tucano Pro), and `surface` is `pro`. |
| `TUCANO_TELEMETRY=off` | Off, whatever is saved. |
| `DO_NOT_TRACK=1` | Off, whatever is saved. |
| `TUCANO_TELEMETRY_URL` | Another base address, only a loopback `http://` one (`http://127.0.0.1:<port>/api`): events go to `<base>/track`. For tests and checking by hand; it also works in a development build, with or without a key. |

## Checking it by hand

A capture server that prints what arrives:

```bash
node -e "require('http').createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { console.log(q.url, b); s.end('{}') }) }).listen(4318, '127.0.0.1')"
```

Then run Tucano against it, on a fresh data folder:

```bash
TUCANO_TELEMETRY_URL=http://127.0.0.1:4318/api TUCANO_DATA=$(mktemp -d) npm run dev
```

`scripts/ui.mjs` (docs/ui-driver.md) takes the same variable. A capture server that appends each body to a file, one a line, gives
`scripts/usage-report.mjs --file <that file>` a path to draw.

Finish the introduction with the box checked (or turn it on in Settings), use the app, and quit it: what was
queued is sent as it quits, and every 30 seconds before that.
