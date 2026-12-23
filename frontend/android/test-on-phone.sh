#!/usr/bin/env bash
# Runs the tests that need a phone, on the one that is connected or on an emulator. Build them first:
#   ./gradlew assembleDebug assembleDebugAndroidTest
# The backend has to run on port 8000 of this computer. The pictures the tests take land in the folder "pictures".
set -euo pipefail
cd "$(dirname "$0")"

adb reverse tcp:8000 tcp:8000
adb install -r -g app/build/outputs/apk/debug/app-debug.apk
adb install -r -g app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell settings put global hide_error_dialogs 1 # another app that is slow would cover Kosh
adb logcat -c
adb logcat >phone.log 2>&1 &
trap 'kill %1 2>/dev/null || true' EXIT
adb shell am instrument -w -r app.kosh.wealth.debug.test/androidx.test.runner.AndroidJUnitRunner | tee tests.log || true
rm -rf pictures
adb pull /sdcard/Android/data/app.kosh.wealth.debug/files pictures || true
grep -q "^OK (" tests.log # the command itself succeeds even when a test fails
