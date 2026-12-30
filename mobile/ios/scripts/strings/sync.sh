#!/bin/sh
# Builds for the simulator with the strings extracted, then syncs the catalog (see sync.py).
set -e
cd "$(dirname "$0")/../.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
xcodegen generate >/dev/null
xcodebuild -project Tucano.xcodeproj -scheme Tucano -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build-strings SWIFT_EMIT_LOC_STRINGS=YES build -quiet
python3 scripts/strings/sync.py build-strings
