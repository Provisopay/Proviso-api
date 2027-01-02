#!/usr/bin/env sh
# Task: A-14 support (issue #19). Backup, restore into a scratch database, and verify
# that every stored draft still matches its hash and every document record still has
# its file. The drill itself (A-14) is a Human task; this script is what it runs.
#
# Usage: DATABASE_URL=... SCRATCH_DATABASE_URL=... sh scripts/restore-check.sh
# Needs pg_dump and psql on the path. Never points at a production database for the
# scratch side: the scratch database is dropped and recreated.
set -eu

: "${DATABASE_URL:?set DATABASE_URL to the database to back up}"
: "${SCRATCH_DATABASE_URL:?set SCRATCH_DATABASE_URL to an empty local database}"

case "$SCRATCH_DATABASE_URL" in
  *127.0.0.1*|*localhost*) ;;
  *) echo "SCRATCH_DATABASE_URL must be a local database"; exit 2 ;;
esac

stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="backup-$stamp.dump"

echo "1/3 backing up to $backup"
pg_dump --format=custom --no-owner --file "$backup" "$DATABASE_URL"

echo "2/3 restoring into the scratch database"
psql "$SCRATCH_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "drop schema public cascade; create schema public;"
pg_restore --no-owner --dbname "$SCRATCH_DATABASE_URL" "$backup"

echo "3/3 verifying hashes in the restored copy"
DATABASE_URL="$SCRATCH_DATABASE_URL" NODE_ENV=production pnpm exec tsx scripts/verify-hashes.ts

echo "restore check passed: $backup"
