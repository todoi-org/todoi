#!/usr/bin/env bash
# Tests scripts/backup.sh for real: backs up the sample workspace, deletes everything, restores it and compares. It runs
# compose.demo.yaml as a Compose project of its own, and removes that project and its volumes at the end. Needs Docker.
#   ./scripts/backup.test.sh          TODOI_PORT=3400 in front when port 3999 is taken
# shellcheck disable=SC2016  # "$UPLOAD_DIR" is for the shell inside the container
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME="todoi-backup-test-$$" COMPOSE_FILE=compose.demo.yaml TODOI_PORT="${TODOI_PORT:-3999}"
work=$(mktemp -d)
folder="$work/two words"
trap 'docker compose down -v --rmi local > /dev/null 2>&1 || true; rm -rf "$work"' EXIT

fail() { echo "FAILED: $*" >&2; exit 1; }
sha() { if command -v sha256sum > /dev/null; then sha256sum; else shasum -a 256; fi; }
app() { docker compose --progress quiet run --rm -T --no-deps app sh -euc "$1" < /dev/null; }
sql() { docker compose exec -T db psql -U todoi -d todoi -qAtc "$1" < /dev/null; }
# Every row and every upload, with its name. \restrict lines hold a new random word in each dump.
state() {
  docker compose exec -T db pg_dump -U todoi -d todoi --inserts < /dev/null | grep -Ev '^\\(un)?restrict ' | LC_ALL=C sort | sha
  app 'cd "$UPLOAD_DIR"; find . -type f -exec sha256sum {} + | sort -k 2' | sha
}
same() { [ "$(state)" = "$before" ] || fail "$1"; }
refused() { # what it says, then the command
  local why=$1 said
  shift
  if said=$("$@" 2>&1); then fail "it should have refused: $*"; fi
  case $said in *"$why"*) ;; *) fail "expected '$why', got: $said" ;; esac
}

echo "== A server with the sample workspace"
docker compose up -d --build --wait --wait-timeout 300
mkdir "$folder"
./scripts/backup.sh "$folder" | tee "$work/said"
[ "$(find "$folder" -type f | wc -l)" -eq 1 ] || fail "expected one file in the folder"
rm "$folder"/*
[ -n "$(docker compose ps -q --status running app)" ] || fail "a backup should leave Todoi running"

# Stopped from here on, so that nothing but a restore changes the data.
docker compose stop app
# Something the sample data doesn't bring back by itself when Todoi starts.
sql "update items set title = 'Kept by the backup' where id = (select id from items order by id limit 1)"
before=$(state)
app 'test -s "$UPLOAD_DIR/.todoi-store"; test "$(ls "$UPLOAD_DIR" | wc -l)" -gt 0' || fail "the sample should have uploads and a .todoi-store"
(cd "$folder" && "$OLDPWD/scripts/backup.sh" .)
file=$(echo "$folder"/todoi-backup-*.tar)
[ -n "$(find "$file" -perm 600)" ] || fail "only its owner should be able to read a backup"

echo "== What it refuses changes nothing"
refused "add --replace" ./scripts/backup.sh restore "$file"
head -c "$(($(wc -c < "$file") / 2))" "$file" > "$work/half.tar"
refused "can't be restored" ./scripts/backup.sh restore "$work/half.tar" --replace
mkdir "$work/parts" && tar -xf "$file" -C "$work/parts"
printf x >> "$work/parts/uploads.tar"
tar -cf "$work/damaged.tar" -C "$work/parts" backup.txt database.dump uploads.tar
refused "uploads.tar is damaged" ./scripts/backup.sh restore "$work/damaged.tar" --replace
# Uploads that can't be unpacked, though the checksum is right: the database is already restored beside the old one by then.
printf 'not a tar file at all' > "$work/parts/uploads.tar"
sed "s/^uploads.tar=.*/uploads.tar=$(sha < "$work/parts/uploads.tar" | cut -d ' ' -f 1)/" "$work/parts/backup.txt" > "$work/backup.txt"
mv "$work/backup.txt" "$work/parts/backup.txt"
tar -cf "$work/halfway.tar" -C "$work/parts" backup.txt database.dump uploads.tar
refused "Nothing was restored" ./scripts/backup.sh restore "$work/halfway.tar" --replace
same "a refused or failed restore changed the data"

echo "== On an empty server"
docker compose down -v
./scripts/backup.sh restore "$file"
same "the restored data isn't what was backed up"

echo "== Over data that changed since, with Todoi running"
docker compose up -d --wait --wait-timeout 300
sql "delete from items"
app 'cd "$UPLOAD_DIR"; rm -rf ./* .todoi-store; echo stray > stray'
./scripts/backup.sh restore "$file" --replace
[ -n "$(docker compose ps -q --status running app)" ] || fail "a restore should start Todoi again"
docker compose up -d --wait --wait-timeout 300
curl -fsS "http://localhost:$TODOI_PORT/api/health" > /dev/null || fail "Todoi doesn't answer after a restore"
docker compose stop app
app 'test ! -e "$UPLOAD_DIR/stray" && test ! -e "$UPLOAD_DIR.old" && test ! -e "$UPLOAD_DIR.restore"' || fail "the old uploads are still there"
[ "$(sql "select string_agg(datname, ' ') from pg_database where datname like 'todoi%'")" = todoi ] || fail "a database was left behind"
[ "$(sql "select count(*) from items where title = 'Kept by the backup'")" = 1 ] || fail "the Items aren't the backup's"
echo "== Passed"
