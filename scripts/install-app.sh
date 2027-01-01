#!/bin/sh
# Installs the built app in /Applications. Copying over a running app leaves
# it unable to quit normally, so it is closed first (after its replies end).
# The new app is copied beside the old one and takes its place whole: copied over it, the files the
# new version no longer has would stay inside, and macOS then finds the app's signature broken.
# An old agent-desk.app (the app's first name) is closed and removed.
set -e
APP=/Applications/Tucano.app
OLD=/Applications/agent-desk.app
BUILT="$HOME/Library/Caches/tucano/dist/mac-arm64/Tucano.app"
# Hidden names: a search of the Mac would list the app, and the helpers inside it, under any other name it saw here.
STAGED=/Applications/.Tucano.installing.app
PREVIOUS=/Applications/.Tucano.previous.app
running() { pgrep -f "$APP/Contents/MacOS/Tucano\$" >/dev/null || pgrep -f "$OLD/Contents/MacOS/agent-desk\$" >/dev/null; }
# Stopped halfway, the app that was there goes back.
finish() {
  if [ ! -e "$APP" ] && [ -d "$PREVIOUS" ]; then mv "$PREVIOUS" "$APP"; fi
  rm -rf "$STAGED"
}
trap finish EXIT
rm -rf "$STAGED"
ditto "$BUILT" "$STAGED"
if running; then
  echo "Closing the running app…"
  for name in Tucano agent-desk; do
    osascript -e 'with timeout of 20 seconds' -e "tell application \"$name\" to quit" -e 'end timeout' >/dev/null 2>&1 || true
  done
  for _ in $(seq 1 30); do running || break; sleep 1; done
  if running; then echo "The app did not close. Quit it with ⌘Q and run this again." >&2; exit 1; fi
fi
if [ -d "$APP" ]; then
  rm -rf "$PREVIOUS"
  mv "$APP" "$PREVIOUS"
fi
mv "$STAGED" "$APP"
rm -rf "$PREVIOUS"
if [ -d "$OLD" ]; then
  rm -rf "$OLD"
  osascript -e 'tell application "System Events" to delete login item "agent-desk"' >/dev/null 2>&1 || true
  echo "Removed the old agent-desk.app."
fi
echo "Instalado em $APP"
