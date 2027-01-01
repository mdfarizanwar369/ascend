#!/usr/bin/env bash
set -euo pipefail
QA="$RUNNER_TEMP/iphone-qa"
events="$QA/replay-events.json"
xcrun simctl status_bar "$QA_UDID" override --time '9:41' --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState discharging --batteryLevel 100 || true
launch=$(xcrun simctl launch --stdout="$QA/native-stdout.log" --stderr="$QA/native-stderr.log" "$QA_UDID" fit.getascend.app)
printf '%s\n' "$launch"
app_pid=${launch##*: }
show_diagnostics() {
  for item in "$QA/native-stdout.log" "$QA/native-stderr.log"; do
    if [ -f "$item" ]; then tail -n 35 "$item"; fi
  done
  xcrun simctl spawn "$QA_UDID" log show --last 5m --style compact --predicate 'process == "App" OR ((process == "SpringBoard" OR process == "runningboardd") AND eventMessage CONTAINS "fit.getascend.app")' | tail -n 45 || true
  xcrun simctl io "$QA_UDID" screenshot "$QA/replay-timeout.png"
  tail -n 50 "$QA/frontend.log"
  tail -n 25 "$QA/api.log"
}
count=0
for iteration in {1..280}; do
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
  if [ "$iteration" -eq 45 ] && [ ! -f "$events" ]; then
    if ! kill -0 "$app_pid" 2>/dev/null; then
      show_diagnostics
      exit 1
    fi
  fi
  sleep 1
done
if [ -f "$events" ]; then cat "$events"; fi
show_diagnostics
exit 1
