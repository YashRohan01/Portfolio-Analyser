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
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
adb shell am instrument -w -r app.kosh.wealth.debug.test/androidx.test.runner.AndroidJUnitRunner | tee tests.log || true
rm -rf pictures
adb pull /sdcard/Android/data/app.kosh.wealth.debug/files pictures || true
if ! grep -q "^OK (" tests.log; then # the command itself succeeds even when a test fails
  echo "What the phone said about keys, windows and Kosh:"
  grep -E "Kosh|kosh|Capacitor|Input(Dispatcher|Method)|WindowManager|ActivityTaskManager|BackPreview|OnBackInvoked|TestRunner|ANR" phone.log | tail -1000 || true
  exit 1
fi

# The version that is installed by hand is shrunk, which can leave out too much. It has to open as well
direct=app/build/outputs/apk/direct/app-direct.apk
if [ -f $direct ]; then
  adb install -r $direct
  adb shell am start -W -n app.kosh.wealth.direct/app.kosh.wealth.MainActivity
  for try in $(seq 20); do
    adb exec-out uiautomator dump /dev/tty 2>/dev/null | grep -q "Log in" && break
    [ "$try" != 20 ] || { echo "The shrunk app did not open" && exit 1; }
    sleep 2
  done
  adb exec-out screencap -p >pictures/direct.png
fi

# The app updates itself to the version in "next" (made in ci.yml), once somebody has left it
if [ -d next ]; then
  app=app.kosh.wealth.debug
  (cd next && exec python3 -m http.server 9000 >/dev/null 2>&1) &
  adb reverse tcp:9000 tcp:9000
  adb shell am force-stop $app
  adb shell appops set $app REQUEST_INSTALL_PACKAGES allow
  echo '<map><string name="source">http://localhost:9000</string><string name="away">1</string></map>' |
    adb shell "run-as $app sh -c 'mkdir -p shared_prefs && cat >shared_prefs/updates.xml'"
  adb shell am start -W -n $app/app.kosh.wealth.MainActivity
  sleep 8
  adb exec-out screencap -p >pictures/update.png
  adb shell input keyevent HOME
  for _ in $(seq 30); do
    adb shell dumpsys package $app | grep -q versionCode=999999 && echo "It updated itself" && exit 0
    sleep 3
  done
  adb shell dumpsys package $app | grep -m1 versionCode
  echo "The app did not update itself" && exit 1
fi
