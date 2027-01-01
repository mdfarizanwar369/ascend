#!/usr/bin/env bash
set -euo pipefail
QA="$RUNNER_TEMP/iphone-qa"
events="$QA/replay-events.json"
xcrun simctl status_bar "$QA_UDID" override --time '9:41' --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState unplugged --batteryLevel 100 || true
xcrun simctl launch "$QA_UDID" fit.getascend.app
count=0
for iteration in {1..360}; do
  if [ -f "$events" ]; then
    current=$(grep -c '"passed":true' "$events" || true)
    if [ "$current" -gt "$count" ]; then
      xcrun simctl io "$QA_UDID" screenshot "$QA/replay-$current.png" >/dev/null
      count=$current
    fi
    if grep -qE '"phase":"(done|fatal)"' "$events"; then
      cat "$events"
      node - "$events" <<'NODE'
const fs = require("node:fs");
const events = fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
const denied = events.filter(event => event.phase === "denied" && event.native).map(event => event.role);
const success = new Set(events.filter(event => event.phase === "exercise" && event.passed).map(event => event.slug));
if (events.find(event => event.phase === "fatal") || !events.find(event => event.phase === "done") || !denied.includes("member") || !denied.includes("gym") || success.size < 3) process.exitCode = 1;
NODE
      exit
    fi
  fi
  sleep 1
done
if [ -f "$events" ]; then cat "$events"; fi
xcrun simctl io "$QA_UDID" screenshot "$QA/replay-timeout.png"
tail -n 50 "$QA/frontend.log"
tail -n 25 "$QA/api.log"
exit 1
