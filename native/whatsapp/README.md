# tucano-whatsapp

This program links one WhatsApp number to Tucano as a linked device, by QR code or by a pairing
code, using [whatsmeow](https://github.com/tulir/whatsmeow). Tucano runs one process per number
and talks to it in newline-delimited JSON over stdin and stdout. [PROTOCOL.md](PROTOCOL.md) has
the details, and the TypeScript side is `src/core/whatsapp/link.ts`.

The program does four things: it links the number, keeps the connection up, hands over what
arrives, and sends what the core asks it to. Every rule (access, approvals, limits, storage) stays
in the core. It handles one-to-one chats and groups; broadcasts, status and channels are ignored.

## Build

The program needs Go. `go.mod` sets the version, and `GOTOOLCHAIN=auto`, Go's default, downloads
that version when the installed one is older. It is pure Go (the SQLite driver is
`modernc.org/sqlite`), so one machine can build every target with `CGO_ENABLED=0`:

```sh
node scripts/whatsapp-link.mjs darwin arm64   # or: darwin x64, win32 x64, linux x64, linux arm64
# → build/whatsapp/<os>-<arch>/tucano-whatsapp[.exe]
```

The script runs `go build -trimpath -ldflags "-s -w"` and skips the build when the sources haven't
changed (`build/whatsapp/<target>/VERSION` holds a hash of them).

Tests need no network:

```sh
cd native/whatsapp && go vet ./... && go test ./...
```

## Licenses

- **whatsmeow** (`go.mau.fi/whatsmeow`) is under the **Mozilla Public License 2.0**. It is used
  unmodified, as an ordinary Go module dependency. None of its files are vendored, copied or
  changed here. Its source is at https://github.com/tulir/whatsmeow, and the exact version is
  pinned in `go.mod` and `go.sum`.
- whatsmeow depends on **`go.mau.fi/libsignal`, which is under GPL-3.0**. It is linked into this
  binary, which therefore has to be distributed under terms compatible with GPL-3.0. MPL-2.0 allows
  combination with GPL-3.0 (section 3.3). The program runs as a separate process and speaks to
  Tucano only through JSON on stdin and stdout, which keeps the GPL-3.0 code out of the Apache-2.0
  app. Shipping this binary still has two consequences:
  - Distribute this folder's source, and the source of every dependency, with the binary, or offer
    it.
  - Include the GPL-3.0 and MPL-2.0 license texts, and the notices of the other dependencies.
    These are BSD, MIT, ISC and Apache-2.0: `golang.org/x/*`, `google.golang.org/protobuf`,
    `modernc.org/*`, `go.mau.fi/util` (MPL-2.0), `github.com/rs/zerolog`, `filippo.io/edwards25519`
    and others. `go version -m tucano-whatsapp` lists them.

  This folder is therefore licensed under **GPL-3.0** (`LICENSE`), unlike the rest of Tucano,
  which stays Apache-2.0. `scripts/whatsapp-link.mjs` puts `LICENSE` and a `NOTICES.txt` (every
  linked module, its version and its license text) next to each binary it builds, so they ship
  with the app and the server image; the source is this folder, in the same public repository.

