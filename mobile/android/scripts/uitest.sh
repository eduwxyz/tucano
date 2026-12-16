#!/bin/bash
# Taps through the app on the emulator (app/src/androidTest), on the Tucano it's already paired with.
# Installs over the app (keeping its data and its key), so the pairing stays between runs.
# Usage: scripts/uitest.sh [Class or Class#method]
set -eo pipefail
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
ADB="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}/platform-tools/adb"
./gradlew -q :app:assembleDebug :app:assembleDebugAndroidTest
"$ADB" install -r -t app/build/outputs/apk/debug/app-debug.apk >/dev/null
"$ADB" install -r -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk >/dev/null
# No animations: a character that breathes or a ring that turns would keep the app from ever being idle.
for k in window_animation_scale transition_animation_scale animator_duration_scale; do "$ADB" shell settings put global $k 0; done
# The texts the tests look for are the Portuguese ones.
"$ADB" shell cmd locale set-app-locales sh.tucano.android --locales pt-BR >/dev/null 2>&1 || true
selection=()
if [ -n "${1:-}" ]; then selection=(-e class "sh.tucano.android.$1"); fi
# adb can exit successfully even for a failed test, a crashed runner or an empty selection.
"$ADB" shell am instrument -w -r "${selection[@]}" sh.tucano.android.test/androidx.test.runner.AndroidJUnitRunner | awk '
  /INSTRUMENTATION_STATUS: (test|stack)=|INSTRUMENTATION_STATUS_CODE: -|FAILURES|Tests run|INSTRUMENTATION_FAILED|^OK / { print; fflush() }
  /^OK \([1-9][0-9]* tests?\)/ { passed = 1 }
  END { exit !passed }
'
