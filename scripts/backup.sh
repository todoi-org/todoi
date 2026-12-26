#!/usr/bin/env bash
# Backs up and restores a Todoi that runs with Docker Compose (README › Production):
#   ./scripts/backup.sh [folder]                       writes <folder>/todoi-backup-<date>-<time>.tar (default: backups/)
#   ./scripts/backup.sh restore <file> [--replace]     --replace: this server already holds data, and it may go
# The file holds the database and the uploads folder, the hidden .todoi-store included. COMPOSE_FILE and
# COMPOSE_PROJECT_NAME choose another setup, as they do for `docker compose` itself.
# shellcheck disable=SC2016  # "$UPLOAD_DIR" is for the shell inside the container
set -euo pipefail
umask 077                     # a backup holds everybody's data: only its owner may read it
export COPYFILE_DISABLE=1     # macOS tar would add files of its own

DB=todoi DB_USER=todoi        # as in compose.yaml
PARTS="backup.txt database.dump uploads.tar"

usage() { sed -n '3,4s/^#   //p' "$0"; }
say() { printf '%s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
sha() { if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi | cut -d ' ' -f 1; }
compose() { docker compose --progress quiet "$@"; }
# In a container of the app's own, so it works whether Todoi runs or not. The uploads folder is "$UPLOAD_DIR" there.
in_app() { compose run --rm -T --no-deps app sh -euc "$1"; }
in_db() { compose exec -T db "$@"; }
sql() { compose exec -T -e PGOPTIONS=--client-min-messages=warning db psql -U "$DB_USER" -d "$1" -v ON_ERROR_STOP=1 -qAtc "$2" </dev/null; }

part() { tar -xOf - "$2" < "$1"; }
noted() { sed -n "s/^$2=//p" <<< "$1"; }

# Everything a restore relies on: the three parts, each to the letter as it was written, and a dump PostgreSQL can read.
check() {
  local file=$1 info name
  [ "$(tar -tf - < "$file" 2>/dev/null | tr '\n' ' ')" = "$PARTS " ] || { say "it isn't a complete Todoi backup" >&2; return 1; }
  info=$(part "$file" backup.txt)
  [ "$(noted "$info" format)" = 1 ] || { say "this version of the script can't read its format" >&2; return 1; }
  for name in database.dump uploads.tar; do
    [ "$(part "$file" "$name" | sha)" = "$(noted "$info" "$name")" ] || { say "$name is damaged" >&2; return 1; }
  done
  part "$file" database.dump | in_db sh -c 'pg_restore --list > /dev/null && cat > /dev/null' || { say "PostgreSQL can't read its database" >&2; return 1; }
}

backup() {
  local folder=$1 name file store
  mkdir -p "$folder"
  folder=$(cd "$folder" && pwd)
  [ -n "$(compose ps -q --status running db)" ] || die "the database isn't running. Start it with: docker compose up -d db"
  name=todoi-backup-$(date +%Y-%m-%d-%H%M%S).tar
  file=$folder/$name
  [ ! -e "$file" ] || die "$file already exists."

  # Beside the result, so the last step is a rename: a backup that stops halfway never carries a backup's name.
  work=$(mktemp -d "$folder/.todoi-backup.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  say "Backing up the database…"
  # Before the uploads: a file added meanwhile is then one too many, not one missing.
  in_db pg_dump -U "$DB_USER" -d "$DB" --format=custom --no-owner < /dev/null > "$work/database.dump"
  store=$(sql "$DB" "select driver from upload_store")
  say "Backing up the uploads…"
  # tar ends with 1 when a file went or changed while it was reading, which is ordinary on a running server; 2 is an error.
  in_app 'tar -C "$UPLOAD_DIR" -cf - . || [ $? -eq 1 ]' < /dev/null > "$work/uploads.tar"
  {
    say "format=1"
    say "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    say "store=$store"
    say "database.dump=$(sha < "$work/database.dump")"
    say "uploads.tar=$(sha < "$work/uploads.tar")"
  } > "$work/backup.txt"
  # shellcheck disable=SC2086
  tar -cf - -C "$work" $PARTS > "$work/$name"
  check "$work/$name" || die "the backup didn't come out right, so it was removed."
  mv "$work/$name" "$file"
  say "Done: $file"
  if [ "$store" = r2 ]; then say "Not included: the attachments on Cloudflare R2. Only the database refers to them."; fi
}

# Whatever happens before the swap, the server is left as it was.
restore_ended() {
  local status=$?
  trap - EXIT
  trap '' INT TERM
  if [ "$swapped" = half ]; then
    say "Stopped between the database and the uploads. Todoi stays off: run the same restore again, with --replace." >&2
    exit "$status"
  fi
  if [ "$swapped" = no ]; then
    sql postgres "drop database if exists ${DB}_restore" || true
    in_app 'rm -rf "$UPLOAD_DIR.restore"' < /dev/null || true
    say "Nothing was restored. This server's data is as it was." >&2
  fi
  if [ "$was_running" = yes ]; then compose start app || say "Start Todoi with: docker compose up -d" >&2; fi
  exit "$status"
}

restore() {
  local file=$1 replace=$2 image tables files info
  if [ ! -f "$file" ] || [ ! -r "$file" ]; then die "can't read $file."; fi
  image=$(compose config --images app | grep -v '^postgres:' | head -n 1)
  docker image inspect "$image" > /dev/null 2>&1 || docker compose build app
  compose up -d --wait --no-recreate db
  say "Checking the backup…"
  check "$file" || die "$file can't be restored. Nothing was changed."
  info=$(part "$file" backup.txt)

  tables=$(sql "$DB" "select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")
  files=$(in_app 'ls -A "$UPLOAD_DIR" | wc -l' < /dev/null)
  if [ "$replace" = no ] && { [ "$tables" -gt 0 ] || [ "$files" -gt 0 ]; }; then
    die "this server already holds Todoi data. Nothing was changed. To replace all of it with the backup, add --replace."
  fi

  swapped=no was_running=no
  if [ -n "$(compose ps -q --status running --status restarting app)" ]; then was_running=yes; fi
  trap restore_ended EXIT
  compose stop app
  say "Restoring the database…"
  sql postgres "drop database if exists ${DB}_restore"
  sql postgres "create database ${DB}_restore"
  part "$file" database.dump | in_db pg_restore -U "$DB_USER" -d "${DB}_restore" --no-owner --exit-on-error
  sql "${DB}_restore" "analyze"
  say "Restoring the uploads…"
  part "$file" uploads.tar | in_app 'rm -rf "$UPLOAD_DIR.restore"; mkdir "$UPLOAD_DIR.restore"; tar -C "$UPLOAD_DIR.restore" -xf -'

  # Both are complete. The database changes places in one transaction, the uploads right after it, without a stop between.
  sql postgres "drop database if exists ${DB}_old"
  in_app 'rm -rf "$UPLOAD_DIR.old"' < /dev/null
  sql postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('$DB', '${DB}_restore')" > /dev/null
  trap '' INT TERM
  sql postgres "alter database $DB rename to ${DB}_old; alter database ${DB}_restore rename to $DB"
  swapped=half
  if ! in_app 'mv "$UPLOAD_DIR" "$UPLOAD_DIR.old"; mv "$UPLOAD_DIR.restore" "$UPLOAD_DIR" || { mv "$UPLOAD_DIR.old" "$UPLOAD_DIR"; exit 1; }' < /dev/null; then
    sql postgres "alter database $DB rename to ${DB}_restore; alter database ${DB}_old rename to $DB"
    swapped=no
    die "the uploads folder couldn't be replaced."
  fi
  swapped=yes
  trap - INT TERM
  { sql postgres "drop database ${DB}_old" && in_app 'rm -rf "$UPLOAD_DIR.old"' < /dev/null; } || say "The old data is still there, and the next restore removes it." >&2

  say "Restored the backup of $(noted "$info" created)."
  if [ "$(noted "$info" store)" = r2 ]; then say "Its attachments are on Cloudflare R2, which this backup doesn't hold. Keep the same R2 settings."; fi
  if [ "$was_running" = no ]; then say "Start Todoi with: docker compose up -d"; fi
}

command=${1:-}
case $command in
  -h | --help) usage; exit 0 ;;
  restore)
    shift
    file='' replace=no
    for arg; do
      case $arg in
        --replace) replace=yes ;;
        -*) usage >&2; exit 2 ;;
        *) [ -z "$file" ] || { usage >&2; exit 2; }; file=$arg ;;
      esac
    done
    [ -n "$file" ] || { usage >&2; exit 2; }
    case $file in /*) ;; *) file=$PWD/$file ;; esac ;;
  -*) usage >&2; exit 2 ;;
  *)
    [ $# -le 1 ] || { usage >&2; exit 2; }
    folder=${1:-} ;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
if [ "$command" != restore ]; then
  case $folder in '') folder=$root/backups ;; /*) ;; *) folder=$PWD/$folder ;; esac
fi
cd "$root"
docker compose version > /dev/null 2>&1 || die "this needs Docker Compose."
if [ "$command" = restore ]; then restore "$file" "$replace"; else backup "$folder"; fi
