#!/bin/sh
# Builds the Release archive and uploads it to App Store Connect (TestFlight), signed by the
# Apple account signed in to Xcode (team 9N9CL6P6RG). The app has to exist in App Store
# Connect first. Bump CFBundleVersion in project.yml
# for every upload: the same version can't go up twice.
set -e
cd "$(dirname "$0")/../.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
xcodegen generate
rm -rf build/Tucano.xcarchive build/export
xcodebuild -project Tucano.xcodeproj -scheme Tucano -configuration Release -destination 'generic/platform=iOS' \
  -archivePath build/Tucano.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/Tucano.xcarchive -exportOptionsPlist scripts/store/ExportOptions.plist \
  -exportPath build/export -allowProvisioningUpdates
echo "Uploaded. It shows in App Store Connect › TestFlight in a few minutes, after Apple processes it."
