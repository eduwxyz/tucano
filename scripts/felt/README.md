# The felt pictures

How `src/renderer/src/assets/felt/*.webp` (one gray fur body per character) and `santa-hat.webp` are made. The app only
needs the pictures; this is here to make one for a new character, or to change the fur.

Needs Node 22.18 or later, Blender 5.3 with a graphics card it can render on, and Python 3 with `numpy` and `pillow`. From
the repository's root:

```sh
node scripts/felt/meshes.mjs /tmp/felt                                  # each character's outline as a 3D body
blender -b --factory-startup -P scripts/felt/fur.py -- /tmp/felt all     # fur on it: /tmp/felt/out/<id>.png
blender -b --factory-startup -P scripts/felt/hat.py -- /tmp/felt         # the Christmas hat: /tmp/felt/out/hat.png
python3 scripts/felt/pictures.py /tmp/felt                              # the pictures the app loads
```

`fur.py` takes a list of ids too (`cat,rocket`), and `pictures.py` writes only what is in `out/`. A new character also
needs its place for the hat in `src/renderer/src/components/AgentHat.tsx`; `test/felt.test.ts` says so when either is missing.

The bodies are gray on purpose: the app dyes them in the agent's color (`src/renderer/src/felt.ts`) and lays the eyes on top.
