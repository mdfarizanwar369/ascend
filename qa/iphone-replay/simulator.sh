#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$RUNNER_TEMP/iphone-qa"
xcrun simctl list devices available -j > "$RUNNER_TEMP/iphone-qa/devices.json"
UDID=$(node - "$RUNNER_TEMP/iphone-qa/devices.json" <<'NODE'
const devices = JSON.parse(require("node:fs").readFileSync(process.argv[2])).devices;
const runtimes = Object.keys(devices).filter(key => key.includes("SimRuntime.iOS")).sort().reverse();
for (const runtime of runtimes) {
  const available = devices[runtime].filter(device => device.name.startsWith("iPhone") && device.isAvailable);
  const device = available.find(item => item.name === "iPhone 17 Pro") ?? available[0];
  if (device) {
    console.error(device.name, runtime);
    console.log(device.udid);
    process.exit(0);
  }
}
process.exit(1);
NODE
)
echo "QA_UDID=$UDID" >> "$GITHUB_ENV"
xcrun simctl list devices available | grep -F "$UDID" > "$RUNNER_TEMP/iphone-qa/simulator.txt"
xcrun simctl boot "$UDID"
ditto -x -k "$RUNNER_TEMP/ios-artifact/Ascend-simulator.zip" "$RUNNER_TEMP/iphone-qa"
APP="$RUNNER_TEMP/iphone-qa/App.app"
node - "$APP/capacitor.config.json" <<'NODE'
const fs = require("node:fs");
const file = process.argv[2];
const config = JSON.parse(fs.readFileSync(file));
config.server.url = "http://localhost:3180/";
config.server.appStartPath = "/iphone-qa";
config.server.cleartext = true;
fs.writeFileSync(file, JSON.stringify(config));
NODE
# Capacitor requires a bundled entry file even when the page itself comes from the server.
mkdir "$APP/public/iphone-qa"
cp "$APP/public/launch/index.html" "$APP/public/iphone-qa/index.html"
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' "$APP/Info.plist" || true
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$APP/Info.plist"
/usr/libexec/PlistBuddy -c 'Set :API_KEY AIza00000000000000000000000000000000000' "$APP/GoogleService-Info.plist"
/usr/libexec/PlistBuddy -c 'Set :PROJECT_ID demo-ascend-ios-qa' "$APP/GoogleService-Info.plist"
/usr/libexec/PlistBuddy -c 'Set :IS_GCM_ENABLED false' "$APP/GoogleService-Info.plist"
/usr/libexec/PlistBuddy -c 'Set :IS_ANALYTICS_ENABLED false' "$APP/GoogleService-Info.plist"
codesign --force --deep --sign - "$APP"
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
echo "Installed the Ascend app in the iPhone simulator"
