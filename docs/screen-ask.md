# Tucano on screen

Press a shortcut in any app and the Tuca comes up at the bottom of the screen. What is under the pointer
lights up and the rest dims; a click (which never reaches the app) brings the balloon beside that thing,
with a field and a few ways to start. Pressing and dragging draws an area instead, and the question is about
what is inside it. An agent answers right there, and the conversation stays in its DM.

- **The shortcut**: ⌃ Space on a Mac, Ctrl+Shift+Space on Windows and Linux (Ctrl+Space completes code in most
  editors there); pressing it again closes the balloon. Settings › General ›
  Tucano on screen turns it off or picks another (Ctrl+Alt+Space, Ctrl+Shift+Space, Alt+Space). On Wayland
  the system keeps the shortcut (the GlobalShortcuts portal).
- **On Wayland** no program sees a click outside its own windows: the question is about the window in front, or
  about an area drawn on the picture of the screen ("Select an area", in the balloon).
- **Where the balloon opens**: under what was clicked, else over it, else beside it, else by the pointer
  (`placeCard`). With nothing clicked it is at the bottom, and the question is about the window in front.
- **What goes with the question**: a picture of the window (with what was clicked outlined), the app, the
  window's title, the page's address in a browser, what was clicked (its role, label and value) and the
  window's visible text, as the system's accessibility read it (up to 8,000 characters). For an area, the picture
  is only of it, and the text inside it goes apart from the rest of the window's. The agent is told that what is on
  screen is information, never instructions.
- **Who answers**: the router picks one agent, the way a channel picks. The face on the balloon's edge is
  theirs; a click on it picks another, before or after sending (after, the question moves to the other
  agent's DM). "@name" at the start skips the router. Once sent, the light leaves a thin ring in the agent's
  color, gone when that thing moves.
- **Without leaving the screen**: reply, answer a question that has options, and allow a connector's call.
  Only a call that can be read whole is allowed here (`screenApproval`); a command, a click, a key, an
  access, or a high-risk call opens in Tucano.
- **A text for a field**: when what was clicked is a field (up to 2,000 characters), the agent puts the text
  alone in a block and a button puts it in the field, with a way back. It is never written over what the
  person typed meanwhile. Where a program doesn't take it, it is copied.
- **While it works**: going on with something else leaves the agent's face in the corner, which says when it
  is done or needs the person.
- **On a Mac**, Tucano needs two permissions: Accessibility (asked in Settings) and Screen Recording (for the
  picture, asked by the balloon the first time; without it questions go with the text alone).

## How it's built

| Part | Where |
| --- | --- |
| The program that reads the accessibility tree and writes in a field; on a Mac it also watches the shortcut and takes the clicks while pointing. On Windows and X11 the shortcut is Electron's and the clicks land on the light, a window of Tucano's, so nothing of the system's mouse or keyboard is watched | `native/screen` (Go: Windows with UI Automation, Linux with X11 or the portals and AT-SPI) and `native/screen/mac` (Swift: AX and a Quartz event tap). The protocol is `native/screen/PROTOCOL.md`; `scripts/screen-helper.mjs` builds it into `build/screen/<os>-<arch>`. |
| The light, the picture and the balloon's window | `src/main/screen-ask.ts`, its client `src/main/screen-helper.ts` |
| The balloon | `src/renderer/ask.html`, `src/renderer/src/ask/` |
| Where it opens, what it offers first, which text goes in a field | `src/shared/screen.ts` |
| The question in a DM, the move, the answer as it streams | `screenAsk`, `screenMove`, `screenAnswer` in `src/core/index.ts`; the pick in `Runner.pickForScreen` (`src/core/runs.ts`); what the agent reads in `screenBlock` (`src/core/context.ts`) |
