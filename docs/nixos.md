# NixOS (x86_64 Linux)

The repository's `flake.nix` runs Tucano from source on x86_64 Linux without
downloading Electron or relying on `nix-ld`.

It provides:

- **`devShells.x86_64-linux.default`**: Node 24, nixpkgs' Electron 44 (the
  binary build, `electron_44-bin`), Go, Python 3, `gio`, curl, git and
  `xvfb-run`.
- **`packages.x86_64-linux.tucano`**: the built app (`out/`, `build/`, runtime
  `node_modules`) wrapped around nixpkgs' Electron.

## Development with `nix develop`

```bash
nix develop
npm ci
npm run dev
```

`npm run dev` uses nixpkgs' Electron through `ELECTRON_EXEC_PATH`;
`node_modules/electron` is only the npm shim and its `dist/` is never
downloaded (`ELECTRON_SKIP_BINARY_DOWNLOAD=1` in the shell).

The usual checks work inside the shell:

```bash
npm run typecheck
npm test
npm run build
```

The native WhatsApp helper can be built with the Go that the shell provides:

```bash
cd native/whatsapp && go build -o ../../build/whatsapp/linux-x64/tucano-whatsapp .
```

(Whisper and WhatsApp binaries are optional; the app runs without them.)

## Build and run

```bash
nix build
./result/bin/tucano
```

or directly:

```bash
nix run
```

The package installs `share/applications/tucano.desktop` and the hicolor icons,
so installing it (for example in home-manager or with `nix profile`) adds
Tucano to the desktop's application launcher.

Because the package is not assembled by electron-builder, `app.isPackaged` is
false even when launched from `nix run`. Auto-updates therefore stay off, and
data lives in `~/.config/Tucano Dev` (or `%APPDATA%` equivalents), the same
folder `npm run dev` uses. Set `TUCANO_DATA` to choose another folder.

## NixOS specific fixes

- `src/core/platform.ts` uses `/bin/bash` when it exists and otherwise the
  `bash` found on the app's `PATH`. NixOS does not provide `/bin/bash`.
- The shell's `ELECTRON_EXEC_PATH` and `ELECTRON_OVERRIDE_DIST_PATH` point to
  nixpkgs' Electron, so the app never needs an Electron binary from npm.
- The package's `node_modules/@azure/*` and `node_modules/keytar` are symlinks
  to the repository's `vendor/` directory; the package copies that directory
  next to `node_modules` so the closure has no dangling links.

## Limitations

- Only `x86_64-linux` is declared. Other systems intentionally have no flake
  outputs.
- The Nix package is a source build wrapped around Electron, not a `.deb` or
  AppImage. For those, use the upstream release artifacts.
- The flake's dev shell includes `xvfb-run` so GUI checks can run headless if
  needed; desktop startup uses the normal Wayland/X11 session.
