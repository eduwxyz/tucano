# Tucano on screen

Press a shortcut in any app and a bar opens at once about the window in front, the way Spotlight
opens: its first line names the app and the place in it, and the window's picture and text arrive a
moment later (on Linux, which draws the bar into its own pictures, the picture comes first). Once the
pointer moves, a thin orange outline follows it, and a click on anything points the question at that
thing (the click never reaches the app); the crosshair on the bar points again. An agent answers in
the bar, more questions can follow under the answer, and the conversation stays in the agent's DM.

- **The shortcut**: Ctrl+Space (⌃ Space on a Mac), the same on every system; pressing it again closes
  the bar. Settings › You › Tucano on screen turns it off or picks another (Ctrl+Alt+Space,
  Ctrl+Shift+Space, Alt+Space). On Wayland the system keeps the shortcut for Tucano (the
  GlobalShortcuts portal), and the question is always about the window in front, since no app there
  sees the pointer outside its own windows.
- **What goes with the question**: a picture of the window (with what was clicked outlined in orange),
  the app, the window's title, the page's address in a browser, what was clicked (its role, label
  and value) and the window's visible text, as the system's accessibility read it (up to 8,000
  characters). Without a click it's about the whole window. Once the question is sent, clicks go
  back to the apps.
- **The bar**: the question is the biggest thing on it. ↓ shows four suggestions, Tab the agents,
  and the window's picture shows while the pointer is on the first line. The bar stays out of the
  window's picture only while it is taken, so the person's own screenshots show it.
- **Who answers**: the router picks one agent, the way a channel picks (the classifier when one
  routes, else the router's model; the Tuca when it can't). Tab picks by hand, before or after
  sending; after, the question moves to the other agent's DM. "@name" at the start skips the router.
- **Where it lands**: the chosen agent's DM, marked "From the screen · Slack · #support". With a
  server's Tucano on screen, it lands in your DM there. ⌘↵ (Ctrl+↵) opens it in Tucano.
- **On a Mac**, Tucano needs two permissions: Accessibility (to see the shortcut in any app and read
  what was clicked) and Screen Recording (for the picture). Settings asks for both.

## How it's built

| Part | Where |
| --- | --- |
| The program that watches the shortcut, takes the clicks while pointing and reads the accessibility tree | `native/screen` (Go: Windows with UI Automation, Linux with X11 or the portals and AT-SPI) and `native/screen/mac` (Swift: AX and a Quartz event tap). The protocol is `native/screen/PROTOCOL.md`; `scripts/screen-helper.mjs` builds it into `build/screen/<os>-<arch>`. |
| The highlight, the picture and the bar's window | `src/main/screen-ask.ts`, its client `src/main/screen-helper.ts` |
| The bar | `src/renderer/ask.html`, `src/renderer/src/ask/` |
| The question in a DM, the move, the answer as it streams | `screenAsk`, `screenMove`, `screenAnswer` in `src/core/index.ts`; the pick in `Runner.pickForScreen` (`src/core/runs.ts`); what the agent reads in `screenBlock` (`src/core/context.ts`) |
