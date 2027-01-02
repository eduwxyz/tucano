#!/bin/sh
# Builds the .dmg and .zip for Apple silicon and for Intel Macs and publishes them as a
# GitHub release, tagged with package.json's version. Signed with the keychain's
# Developer ID Application certificate and notarized by Apple, so the .dmg
# opens with no warning. Notarization uses the credentials saved once with
#   xcrun notarytool store-credentials tucano --apple-id <email> --team-id <team>
# (TUCANO_NOTARY_PROFILE names another profile). --no-publish builds and
# stops, for testing.
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
TAG="v$VERSION"
OUT="$HOME/Library/Caches/tucano/release"

# The release notes are this version's section of CHANGELOG.md, between a line on
# what Tucano is and how to install it.
NOTES="$HOME/Library/Caches/tucano/release-notes-$VERSION.md"
mkdir -p "$(dirname "$NOTES")"
SECTION=$(awk -v v="$VERSION" '$0 ~ "^## \\[" v "\\]" { on = 1; next } /^## \[/ { on = 0 } /^\[[0-9.]+\]: / { on = 0 } on' CHANGELOG.md)
[ -n "$(echo "$SECTION" | tr -d '[:space:]')" ] || { echo "CHANGELOG.md has no section for $VERSION." >&2; exit 1; }
cat > "$NOTES" <<NOTES_EOF
**Tucano is a team of AI agents that lives on your computer.** You talk to them in channels, like a work chat; they research, write, code and use your company's tools, and you decide how far each one goes. It runs on the Claude Code, Codex, Cursor, OpenCode, Pi, Antigravity, Grok or Cline CLI you already have, on your own subscription.
$SECTION

## Install

You need a Mac (Apple silicon or Intel), a Linux PC (x64 or ARM64) or a Windows 10/11 PC (x64), and at least one of [Claude Code](https://code.claude.com) or [Codex](https://github.com/openai/codex), installed and signed in.

**On a Mac.** Download \`tucano-mac-arm64.dmg\` below (\`tucano-mac-x64.dmg\` on an Intel Mac), open it and drag Tucano into Applications.

**On Linux.** Ubuntu, Debian and their family: \`tucano-linux-amd64.deb\` (or \`-arm64.deb\`), with \`sudo apt install ./tucano-linux-amd64.deb\`. Other distributions: \`tucano-linux-x86_64.AppImage\` (or \`-arm64.AppImage\`), made executable. The Linux files arrive a few minutes after the release.

**From the Terminal, on either.** Installs Tucano and opens it.

\`\`\`bash
curl -fsSL https://github.com/eduwxyz/tucano/releases/latest/download/install.sh | sh
\`\`\`

**On Windows,** in PowerShell. Installs Tucano for your user, with no admin rights, and opens it:

\`\`\`powershell
irm https://github.com/eduwxyz/tucano/releases/latest/download/install.ps1 | iex
\`\`\`

Or download \`tucano-win-x64.exe\` below. It isn't code-signed: if Windows says it protected your PC, click **More info**, then **Run anyway**. The PowerShell command doesn't get that warning. The Windows file arrives a few minutes after the release, with the Linux ones.

From 0.1.2 on, Tucano updates itself. Every version is in [CHANGELOG.md](https://github.com/eduwxyz/tucano/blob/main/CHANGELOG.md).
NOTES_EOF

if [ "$1" != "--no-publish" ]; then
  [ -z "$(git status --porcelain)" ] || { echo "There are uncommitted changes." >&2; exit 1; }
  gh release view "$TAG" >/dev/null 2>&1 && { echo "Release $TAG already exists: bump the version in package.json." >&2; exit 1; }
fi

IDENTITY="${TUCANO_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | awk '/Developer ID Application/ { print $2; exit }')}"
[ -n "$IDENTITY" ] || { echo "No Developer ID Application certificate in the keychain." >&2; exit 1; }
export APPLE_KEYCHAIN_PROFILE="${TUCANO_NOTARY_PROFILE:-tucano}"

# electron-builder packs the app's dependencies from node_modules. A symlinked folder packs
# only the top-level ones, and an out-of-date one packs the wrong ones: 0.2.52's Mac build
# shipped without electron-updater's fs-extra and quit at launch. So this checkout needs
# its own node_modules, matching package-lock.json (npm ci).
[ -L node_modules ] && { echo "node_modules is a symlink: run npm ci in this checkout." >&2; exit 1; }
npm ls --omit=dev >/dev/null 2>&1 || { echo "node_modules doesn't match package-lock.json: run npm ci." >&2; exit 1; }

# The usage data's write-only key goes into the build (docs/telemetry.md). Without it the release
# works the same and sends no usage data, so it only warns.
# On the Mac it can come from the Keychain (item "tucano-telemetry-secret").
if [ -z "$TUCANO_TELEMETRY_SECRET" ] && command -v security >/dev/null 2>&1; then
  TUCANO_TELEMETRY_SECRET=$(security find-generic-password -s tucano-telemetry-secret -w 2>/dev/null || true)
fi
export TUCANO_TELEMETRY_SECRET
[ -n "$TUCANO_TELEMETRY_SECRET" ] || echo "TUCANO_TELEMETRY_SECRET is not set: this build will send no usage data." >&2
npm run build
# Dictation's whisper-cli, built for each chip and signed with the app (scripts/whisper.mjs).
node scripts/whisper.mjs mac arm64
node scripts/whisper.mjs mac x64
# The WhatsApp link program (native/whatsapp, Go), built for each chip and signed with the app.
node scripts/whatsapp-link.mjs mac arm64
node scripts/whatsapp-link.mjs mac x64
# The program behind Tucano na tela (native/screen/mac, Swift), built for each chip and signed with the app.
node scripts/screen-helper.mjs mac arm64
node scripts/screen-helper.mjs mac x64
npx electron-builder --mac dmg zip --arm64 --x64 --publish never \
  --config.directories.output="$OUT" \
  --config.mac.identity="$IDENTITY" \
  --config.mac.notarize=true \
  --config.artifactName='tucano-mac-${arch}.${ext}'

# Each app.asar must hold the dependencies' dependencies too, not only package.json's list.
for APP in "$OUT/mac-arm64/Tucano.app" "$OUT/mac/Tucano.app"; do
  node --input-type=module -e '
const { listPackage } = await import("@electron/asar")
const files = new Set(listPackage(process.argv[1], { isPack: false }))
const missing = ["fs-extra", "builder-util-runtime", "zod", "express"].filter((m) => !files.has("/node_modules/" + m))
if (missing.length) { console.error(process.argv[1] + " lacks " + missing.join(", ")); process.exit(1) }
' "$APP/Contents/Resources/app.asar"
done

# The apps inside are notarized and stapled; each .dmg gets its own ticket too,
# so a browser download opens without asking. The two go to Apple together.
PIDS=
for ARCH in arm64 x64; do
  DMG="$OUT/tucano-mac-$ARCH.dmg"
  codesign --sign "$IDENTITY" --timestamp "$DMG"
  xcrun notarytool submit "$DMG" --keychain-profile "$APPLE_KEYCHAIN_PROFILE" --wait &
  PIDS="$PIDS $!"
done
for PID in $PIDS; do wait "$PID"; done # set -e stops here if Apple refused either
for ARCH in arm64 x64; do xcrun stapler staple "$OUT/tucano-mac-$ARCH.dmg"; done

# latest-mac.yml tells the installed apps about this version (src/main/updates.ts); each
# app picks its chip's files (electron-updater leaves the arm64 ones out on an Intel Mac).
# The .dmgs were signed and stapled after it was written, so their entries get the final hashes.
node -e '
const fs = require("fs"), crypto = require("crypto")
const [yml, ...dmgs] = process.argv.slice(1)
let text = fs.readFileSync(yml, "utf8")
for (const dmg of dmgs) {
  const data = fs.readFileSync(dmg)
  const sha512 = crypto.createHash("sha512").update(data).digest("base64")
  const name = dmg.split("/").pop().replace(/\./g, "\\.")
  const entry = new RegExp("(- url: " + name + "\\n\\s+sha512: )\\S+(\\n\\s+size: )\\d+")
  if (!entry.test(text)) throw new Error("latest-mac.yml has no entry for " + dmg)
  text = text.replace(entry, (_, a, b) => a + sha512 + b + data.length)
}
fs.writeFileSync(yml, text)
' "$OUT/latest-mac.yml" "$OUT/tucano-mac-arm64.dmg" "$OUT/tucano-mac-x64.dmg"

for ARCH in arm64 x64; do
  APP="$OUT/mac-$ARCH/Tucano.app"
  [ "$ARCH" = x64 ] && APP="$OUT/mac/Tucano.app"
  codesign --verify --deep --strict "$APP"
  spctl --assess --type execute "$APP"
  spctl --assess --type open --context context:primary-signature "$OUT/tucano-mac-$ARCH.dmg"
done
echo "Signed and notarized. Files in $OUT:"
ls -lh "$OUT"/tucano-mac-*

[ "$1" = "--no-publish" ] && exit 0
git push origin HEAD
gh release create "$TAG" "$OUT/tucano-mac-arm64.dmg" "$OUT/tucano-mac-arm64.zip" "$OUT/tucano-mac-arm64.zip.blockmap" "$OUT/tucano-mac-x64.dmg" "$OUT/tucano-mac-x64.zip" "$OUT/tucano-mac-x64.zip.blockmap" "$OUT/latest-mac.yml" install.sh install.ps1 \
  --target "$(git rev-parse HEAD)" --title "Tucano $VERSION" --notes-file "$NOTES"
