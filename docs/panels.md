# Panels

A panel is what the people who make Tucano say or ask inside the app: "do you have it on your phone?", "want to try the
Android app?", "is it giving you trouble here?". Each is written on tucano.sh and reaches the apps **with no update**.

Write one at **tucano.sh/paineis/**, signed in with an email in the site's `LOJA_ADMINS`. Start from a ready one, change the
words, the place, the character, the steps and who sees it, and put it on the air. The panel beside the form is the app's
own component. The apps have it within half an hour. **Encerrar** takes it off the air in the same time.

## What it can have

Up to 8 steps, one thing in each: a title, a text, up to two buttons, and one of these: choose one, choose several, a
grade from 1 to 5, write, leave an email, a QR code, a list of points, a picture. An option or a button leads to any step,
so a form can branch. A button may also open an `https` address or one of the app's screens. It shows in the corner or in
the middle of the window.

It is **data, never code**: there is no HTML or script in a panel, and whatever the app doesn't know makes it leave that
panel out. A new kind of question does need an update, and only the apps that have it show the panels that use it.

## Who sees it

Only the owner, at most **one panel a day**, 20 s after the app opens at the earliest, and only when nothing waits for them,
no window is open and they aren't writing. It can be narrowed by system, desktop or server, app version, days of use,
messages sent, a phone connected or not, a routine on or not, the agents failing or having just finished well, and what
they answered in another panel.

All of that is matched **on the person's computer** (`src/core/panels.ts`). The list is the same for everyone and asking for it
sends nothing. A panel closed without an answer never comes back, unless it says after how many days (twice at most).

**Settings › Surveys and notices** turns panels off, and `TUCANO_FEEDBACK_URL=off` does it for a whole computer.

## What comes back

- **An answer**, with the panel, the step, the version, the system, the language and the install's random id, the same the
  surveys use. It has nothing to do with the [usage data](telemetry.md)'s ids.
- **An email** goes alone: no install id, no version, and only the day it came. It can't be tied to the answers.
- With the usage data on (second terms), the `panel` event says a panel was shown, answered or closed, never what was said.

## The code

| Where | What |
| --- | --- |
| `src/shared/panels.ts` | The format and its checks, the same for the app, the site and the page |
| `src/core/panels.ts` | Reads the list, picks which is due, sends the answers. What was shown is in `install.json` |
| `src/renderer/src/components/PanelCard.tsx`, `panels.css` | How a panel looks. The app's own requests use it too (`UsageSetting.tsx`) |
| `src/renderer/src/components/Panels.tsx` | The quiet moment, and what each button does |
| `src/panels-page` | The page where they are written, with the ready ones (`templates.ts`) |
| `site/paineis.js`, `site/supabase/migrations/0008_paineis.sql` | The routes and the tables |

To try it on this computer, point an app at a site running here: `TUCANO_FEEDBACK_URL=http://127.0.0.1:8787/api`.
