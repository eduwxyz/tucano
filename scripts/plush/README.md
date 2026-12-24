# The plush pictures

How `src/renderer/src/assets/felt/*.webp` (one gray fur body per character), `assets/hats/*.webp` (its Christmas hat) and
`assets/plush-eye.webp` are made. The app only needs the pictures; this is here to make them for a new character, or to
change the fur.

Needs Node 22.18 or later and Google Chrome (the strands are drawn in it, with WebGL2). From the repository's root:

```sh
node scripts/plush/make.mjs                 # everything, about half a minute
node scripts/plush/make.mjs cat,rocket      # some characters
node scripts/plush/make.mjs all /tmp/plush  # somewhere else, to compare first
```

- `fur.js` covers an outline in strands: how they grow, how they are lit, how they are drawn.
- `hat.js` fits the hat to each head. A new character needs its place in `HATS` there; `make.mjs` says so when it is missing,
  and `test/felt.test.ts` when a picture is.

The bodies are gray on purpose: the app dyes them in the agent's color (`src/renderer/src/felt.ts`) and lays the eyes on top.
The code says "felt" where the finish is saved: it was the finish's name before the plush, and what people have saved keeps it.
