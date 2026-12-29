#!/usr/bin/env bash
# Nightly encrypted backup (docs/BACKUP_RESTORE_HE.md, section 0). Run by .github/workflows/nightly-backup.yml; off until the owner turns it on.
# The database goes pg_dump -> gpg (AES256) -> one file. Nothing unencrypted is ever written to disk, and nothing about the data is printed.
# Needs: GM_BACKUP_DB_URL, GM_BACKUP_PASSPHRASE, GM_BACKUP_BUCKET, GM_BACKUP_S3_ENDPOINT (R2) and AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.
set -euo pipefail
umask 077
for v in GM_BACKUP_DB_URL GM_BACKUP_PASSPHRASE GM_BACKUP_BUCKET GM_BACKUP_S3_ENDPOINT; do [ -n "${!v:-}" ] || { echo "missing: $v"; exit 2; }; done
[ "${#GM_BACKUP_PASSPHRASE}" -ge 20 ] || { echo "GM_BACKUP_PASSPHRASE must have 20 characters or more"; exit 2; }
KEEP_DAYS="${GM_BACKUP_KEEP_DAYS:-28}"; KEEP_LAST=7; MIN_TABLES="${GM_BACKUP_MIN_TABLES:-100}"
# R2 does not take the newer default checksums of the AWS CLI
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required AWS_DEFAULT_REGION=auto
pg() { # the client must be as new as the server (17). GM_BACKUP_PG=local uses the installed one (tests)
  if [ "${GM_BACKUP_PG:-docker}" = local ]; then "$@"; else docker run --rm -i --network host -e PGURL postgres:17-alpine "$@"; fi; }
s3() { aws --endpoint-url "$GM_BACKUP_S3_ENDPOINT" "$@"; }
export PGURL="$GM_BACKUP_DB_URL"
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
name="givemitz-$(date -u +%Y-%m-%dT%H%MZ).dump.gpg"; f="$dir/$name"
crypt() { gpg --batch --quiet --no-tty --pinentry-mode loopback --passphrase-fd 3 "$@" 3<<<"$GM_BACKUP_PASSPHRASE"; }

pg sh -c 'pg_dump "$PGURL" --schema=public --schema=auth --no-owner --no-privileges -Fc' | crypt --symmetric --cipher-algo AES256 --compress-algo none -o "$f"
# the file is opened again with the same password and read to its end: a backup that cannot be opened is not a backup
tables=$(crypt --decrypt "$f" | pg pg_restore --list | grep -c ' TABLE DATA public ' || true)
[ "$tables" -ge "$MIN_TABLES" ] || { echo "backup is not complete ($tables tables)"; exit 1; }
crypt --decrypt "$f" | pg pg_restore --data-only -f /dev/null
size=$(stat -c %s "$f")
s3 s3api put-object --bucket "$GM_BACKUP_BUCKET" --key "$name" --body "$f" >/dev/null
[ "$(s3 s3api head-object --bucket "$GM_BACKUP_BUCKET" --key "$name" --query ContentLength --output text)" = "$size" ] || { echo "the uploaded file differs"; exit 1; }
echo "backup saved and checked: $name"

# old files: older than KEEP_DAYS, but the newest KEEP_LAST always stay (a month without backups must not end with none)
limit="givemitz-$(date -u -d "-$KEEP_DAYS days" +%Y-%m-%d)"
s3 s3api list-objects-v2 --bucket "$GM_BACKUP_BUCKET" --prefix givemitz- --query 'Contents[].Key' --output text | tr '\t' '\n' \
 | { grep -E '^givemitz-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{4}Z\.dump\.gpg$' || true; } | sort | head -n -"$KEEP_LAST" | while read -r k; do
  if [[ "$k" < "$limit" ]]; then s3 s3api delete-object --bucket "$GM_BACKUP_BUCKET" --key "$k" >/dev/null; echo "deleted after $KEEP_DAYS days: $k"; fi
done
