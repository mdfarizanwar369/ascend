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
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' "$APP/Info.plist" || true
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$APP/Info.plist"
codesign --force --sign - "$APP"
python3 - "$UDID" "$APP" <<'PY'
import subprocess
import sys
import time

device, app = sys.argv[1:]
for attempt in range(1, 31):
    try:
        result = subprocess.run(["xcrun", "simctl", "install", device, app], timeout=20, capture_output=True, text=True)
        if result.returncode == 0:
            print("Installed the Ascend app in the iPhone simulator", flush=True)
            break
        if attempt == 1 or attempt % 5 == 0:
            print(f"Simulator install attempt {attempt}\n{result.stderr.strip()}", flush=True)
    except subprocess.TimeoutExpired:
        print(f"Simulator install attempt {attempt} timed out", flush=True)
    time.sleep(5)
else:
    sys.exit("Simulator never became ready for app installation")
PY
