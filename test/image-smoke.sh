#!/usr/bin/env bash
set -euo pipefail
image=${1:?supply the Docker image under test}
network="wr-test-$$"
db="wr-postgres-$$"
app="wr-app-$$"
cleanup() {
  docker rm -fv "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
docker network create "$network" >/dev/null
trap cleanup EXIT
docker run --rm --network none "$image" node -e '
  const fs = require("node:fs"), assert = require("node:assert/strict");
  assert.notEqual(process.getuid(), 0);
  assert.deepEqual(fs.readdirSync("public/voices8"), []);
  assert.equal(fs.readFileSync("public/tempo.js", "utf8").trim(), "export const tempo = {};");
  assert(!fs.existsSync(".env"));'
secret=$(openssl rand -hex 24)
docker run -d --name "$db" --network "$network" -e POSTGRES_PASSWORD="$secret" postgres:18-alpine >/dev/null
for _ in {1..40}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker run -d --name "$app" --network "$network" --read-only --cap-drop=ALL \
  -e DATABASE_URL="postgresql://postgres:$secret@$db:5432/postgres" \
  -e BASE_PATH=/review -e CHILD_PIN=123456 -e ADMIN_PIN=654321 -e SESSION_SECRET="$secret" \
  -e SEED_DEMO=true -p 127.0.0.1:3000:3000 "$image" >/dev/null
base=http://127.0.0.1:3000/review
curl -fsS --retry 10 --retry-delay 1 --retry-all-errors "$base/api/health" | jq -e '.status == "ok"'
curl -fsS "$base/" | grep -q '<title>'
curl -fsS "$base/voice.js" | grep -q 'en-GB'
curl -fsS "$base/voice.js" | grep -q 'en-US'
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/api/dashboard")" = 401
cookie=$(curl -fsS -D - -o /dev/null -H 'Content-Type: application/json' \
  -d '{"role":"child","pin":"123456"}' "$base/api/auth/login" | awk 'tolower($1)=="set-cookie:" {split($2,c,";");print c[1]}')
test -n "$cookie"
curl -fsS -H "Cookie: $cookie" "$base/api/dashboard" | jq -e '.total > 0 and .daily_limit == 15'
