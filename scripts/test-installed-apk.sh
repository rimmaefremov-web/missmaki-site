#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/missmaki-install-report
exec > >(tee /tmp/missmaki-install-report/install.txt) 2>&1
pkg=ru.missmaki.kitchenprinter.production
adb shell getprop ro.build.version.release
for testapk in android-printer/distribution/legacy-kitchen-test-install-fixture.apk android-printer/distribution/MissMaki-Photo-Auto-1.0.apk; do adb install -r "$testapk"; done
set +e
adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.1.apk
old101=$?
adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.2.apk
old102=$?
set -e
echo "Original install status: 1.0.1=$old101 1.0.2=$old102"
if [ "$old102" = 0 ]; then adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"; fi
adb shell am force-stop "$pkg"
if [ -f android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk ]; then
 adb install -r android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk
 adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"
 sleep 6
 adb shell pidof "$pkg"
 adb exec-out screencap -p > /tmp/missmaki-install-report/upgrade.png
 adb shell dumpsys package "$pkg" > /tmp/missmaki-install-report/package.txt
 adb shell am force-stop "$pkg"
 adb uninstall "$pkg"
 adb install android-printer/distribution/MissMaki-Kitchen-1.0.3-installfix.apk
 adb shell am start -W -n "$pkg/ru.missmaki.kitchenprinter.MainActivity"
 sleep 6
 adb shell pidof "$pkg"
 adb exec-out screencap -p > /tmp/missmaki-install-report/clean-install.png
else
 test "$old101" = 0
 test "$old102" = 0
fi
adb logcat -d -b crash > /tmp/missmaki-install-report/crash.txt
if grep -F "Process: $pkg" /tmp/missmaki-install-report/crash.txt; then exit 1; fi
