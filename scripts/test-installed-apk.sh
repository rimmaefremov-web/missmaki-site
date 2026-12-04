#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/missmaki-install-report
exec > >(tee /tmp/missmaki-install-report/install.txt) 2>&1
pkg=ru.missmaki.kitchenprinter.production
adb shell getprop ro.build.version.release
for testapk in android-printer/distribution/MissMaki-Photo-Auto-1.0.apk; do adb install -r "$testapk"; done
adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.1.apk
adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.2.apk
adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"
adb shell am force-stop "$pkg"
if [ -f android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk ]; then
 adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk
 adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"
 adb shell dumpsys package "$pkg" > /tmp/missmaki-install-report/package.txt
 adb shell am force-stop "$pkg"
 adb uninstall "$pkg"
 adb install android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk
 adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"
fi
adb logcat -d -b crash > /tmp/missmaki-install-report/crash.txt
if grep -F "Process: $pkg" /tmp/missmaki-install-report/crash.txt; then exit 1; fi
