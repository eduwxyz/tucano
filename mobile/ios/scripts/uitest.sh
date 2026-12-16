#!/bin/bash
# Taps through the app in the simulator (UITests/), on the Tucano it's already paired with.
# Usage: scripts/uitest.sh [simulator id] [-only-testing:TucanoUITests/NavigationTests/testX]
set -eo pipefail
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
SIM="${1:-$(xcrun simctl list devices booted | grep -oE '[0-9A-F-]{36}' | head -1)}"
shift || true
xcodegen generate >/dev/null
# OrgShots is a separate recording tool. Run it only when selected explicitly.
if [ "$#" -eq 0 ]; then
  set -- -only-testing:TucanoUITests/NavigationTests -only-testing:TucanoUITests/MoreTests -only-testing:TucanoUITests/OverSheetsTests
fi
xcodebuild test -project Tucano.xcodeproj -scheme Tucano -destination "platform=iOS Simulator,id=$SIM" \
  -derivedDataPath build-uitest -parallel-testing-enabled NO -testLanguage pt-BR -testRegion BR "$@" 2>&1 | awk '/Test Case|error:|failed|passed|\*\* TEST/ { print; fflush() }'
