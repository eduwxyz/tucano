# Tucano on screen

Hold a key, click anything in any app, and ask about it. An agent answers in a bar over that app,
and the conversation stays in the agent's DM.

- **The key**: the right Option on a Mac. On Windows and Linux, Ctrl+Space held for a moment (a
  quick tap still reaches the app). Settings › You › Tucano on screen turns it off or picks another
  key. On Wayland the system keeps the shortcut for Tucano (the GlobalShortcuts portal), and it asks
  about the window in front, since no app there sees the pointer outside its own windows.
- **What goes with the question**: a picture of the window with what was clicked outlined in orange,
  the app, the window's title, the page's address in a browser, what was clicked (its role, label
  and value) and the window's visible text, as the system's accessibility read it (up to 8,000
  characters). Let go without clicking and it's about the whole window.
- **Who answers**: the router picks one agent, the way a channel picks (the classifier when one
  routes, else the router's model; the Tuca when it can't). Tab picks by hand, before or after
  sending; after, the question moves to the other agent's DM. "@name" at the start skips the router.
- **Where it lands**: the chosen agent's DM, marked "From the screen · Slack · #support". With a
  server's Tucano on screen, it lands in your DM there. ⌘↵ (Ctrl+↵) opens it in Tucano.
- **On a Mac**, Tucano needs two permissions: Accessibility (to see the key in any app and read what
  was clicked) and Screen Recording (for the picture). Settings asks for both.

## How it's built

| Part | Where |
| --- | --- |
| The program that watches the key, takes the click and reads the accessibility tree | `native/screen` (Go: Windows with UI Automation, Linux with X11 or the portals and AT-SPI) and `native/screen/mac` (Swift: AX and a Quartz event tap). The protocol is `native/screen/PROTOCOL.md`; `scripts/screen-helper.mjs` builds it into `build/screen/<os>-<arch>`. |
| The highlight, the picture and the bar's window | `src/main/screen-ask.ts`, its client `src/main/screen-helper.ts` |
| The bar | `src/renderer/ask.html`, `src/renderer/src/ask/` |
| The question in a DM, the move, the answer as it streams | `screenAsk`, `screenMove`, `screenAnswer` in `src/core/index.ts`; the pick in `Runner.pickForScreen` (`src/core/runs.ts`); what the agent reads in `screenBlock` (`src/core/context.ts`) |
