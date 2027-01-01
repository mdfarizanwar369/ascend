#!/usr/bin/env bash
set -euo pipefail
QA="$RUNNER_TEMP/iphone-qa"
mkdir -p "$QA"
export HOMEBREW_NO_AUTO_UPDATE=1

npm ci > "$QA/npm.log" 2>&1 &
install=$!
npm install --prefix "$QA/firebase" firebase-tools@15.24.0 --no-audit --no-fund > "$QA/firebase-install.log" 2>&1 &
firebase_install=$!
ffmpeg_install=
if ! command -v ffmpeg >/dev/null; then
  npm install --prefix "$QA/media" @ffmpeg-installer/darwin-arm64@4.1.5 --no-audit --no-fund > "$QA/ffmpeg-install.log" 2>&1 &
  ffmpeg_install=$!
fi
if ! brew list --versions postgresql@17; then
  brew install postgresql@17
fi
pg="$(brew --prefix postgresql@17)/bin"
"$pg/initdb" -D "$QA/postgres" -U iosqa --auth=trust --no-locale --encoding=UTF8 > "$QA/postgres-init.log"
"$pg/pg_ctl" -D "$QA/postgres" -l "$QA/postgres.log" -o "-p 55471 -h 127.0.0.1" -w start
"$pg/createdb" -h 127.0.0.1 -p 55471 -U iosqa ascendqa
"$pg/psql" "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'create table schema_migrations (filename text primary key, applied_at timestamptz not null default now())'
for migration in backend/migrations/*_seed_founder_*leads.sql; do
  [ -f "$migration" ] || continue
  filename=$(basename "$migration")
  printf "insert into schema_migrations(filename) values('%s');\n" "$filename" | "$pg/psql" "$DATABASE_URL" -v ON_ERROR_STOP=1
done

wait "$firebase_install" || { tail -n 25 "$QA/firebase-install.log"; exit 1; }
printf '{"emulators":{"auth":{"host":"127.0.0.1","port":9099},"ui":{"enabled":false},"singleProjectMode":true}}\n' > "$QA/firebase.json"
"$QA/firebase/node_modules/.bin/firebase" emulators:start --only auth --project "$GOOGLE_CLOUD_PROJECT" --config "$QA/firebase.json" --non-interactive > "$QA/firebase.log" 2>&1 &
wait "$install" || { tail -n 25 "$QA/npm.log"; exit 1; }
npm run build --workspace shared > "$QA/shared.log" 2>&1 || { tail -n 30 "$QA/shared.log"; exit 1; }
npm run build --workspace backend > "$QA/backend-build.log" 2>&1 || { tail -n 30 "$QA/backend-build.log"; exit 1; }
(cd backend && node dist/src/db/migrate.js) > "$QA/migrate.log" 2>&1 || { tail -n 30 "$QA/migrate.log"; exit 1; }
node qa/iphone-replay/stage.cjs
(cd backend && PORT=4000 node dist/src/server.js) > "$QA/api.log" 2>&1 &
echo 'Started the Ascend API with isolated test accounts'

mkdir -p frontend/public/iphone-qa-clips
if [ -n "$ffmpeg_install" ]; then
  wait "$ffmpeg_install" || { tail -n 20 "$QA/ffmpeg-install.log"; exit 1; }
  export PATH="$QA/media/node_modules/@ffmpeg-installer/darwin-arm64:$PATH"
fi
command -v ffmpeg
get_clip() {
  local name=$1
  local url=$2
  local filter=${3:-scale=640:-2}
  ffmpeg -nostdin -v error -y -rw_timeout 25000000 -ss 1 -i "$url" -t 5 -an -vf "$filter" -pix_fmt yuv420p -c:v libx264 -movflags +faststart -threads 2 "frontend/public/iphone-qa-clips/$name.mp4"
}
get_clip push-up https://videos.pexels.com/video-files/5802475/5802475-hd_1920_1080_30fps.mp4 'scale=640:-2,crop=408:234:72:118' &
clip_one=$!
get_clip bodyweight-reverse-lunge https://videos.pexels.com/video-files/8456719/8456719-hd_1080_1920_25fps.mp4 &
clip_two=$!
get_clip jumping-jack https://videos.pexels.com/video-files/7746545/7746545-hd_1080_1920_30fps.mp4 &
clip_three=$!
get_clip pull-ups https://videos.pexels.com/video-files/5752496/5752496-uhd_2160_3840_25fps.mp4 &
clip_four=$!
for clip in "$clip_one" "$clip_two" "$clip_three" "$clip_four"; do wait "$clip"; done
echo 'Prepared four full-body exercise clips'

(cd frontend && ../node_modules/.bin/next dev --webpack --hostname localhost --port 3180) > "$QA/frontend.log" 2>&1 &
for attempt in {1..36}; do
  if curl --fail --silent --max-time 15 'http://localhost:3180/iphone-qa' -o /dev/null; then
    if ! curl --fail --silent --show-error --max-time 90 'http://localhost:3180/training-3d?view=compare' -o /dev/null; then
      tail -n 45 "$QA/frontend.log"
      exit 1
    fi
    if ! curl --fail --silent --show-error 'http://localhost:3180/api/v1/health/ready' -o /dev/null; then
      tail -n 45 "$QA/api.log"
      exit 1
    fi
    echo 'Ascend frontend and API are ready for the simulator'
    exit 0
  fi
  sleep 2
done
tail -n 40 "$QA/frontend.log"
tail -n 20 "$QA/api.log"
exit 1
