#!/usr/bin/env bash
# Run as the dedicated backup user. The recipient file contains public age keys.
set -euo pipefail
umask 077

config=${OPENMUSIC_BACKUP_CNF:?Set the path to the private MariaDB client option file}
root=${OPENMUSIC_BACKUP_DIR:?Set the path to a private backup directory}
recipients=${OPENMUSIC_BACKUP_RECIPIENTS:?Set the path to the age public recipient list}
database=${OPENMUSIC_BACKUP_DB:-openmusic}
[[ $database =~ ^[a-zA-Z0-9_]+$ ]]
[[ -f $config && $(stat -c '%a:%u' "$config") == "600:$UID" ]]
mkdir -p -m 700 -- "$root"
root=$(realpath -- "$root")
repo=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
[[ $root != "$repo" && $root != "$repo/"* && $(stat -c '%a:%u' "$root") == "700:$UID" ]]

tmp=$(mktemp "$root/.openmusic-XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
destination="$root/openmusic-$(date -u +%Y%m%dT%H%M%SZ).sql.age"

mariadb-dump --defaults-extra-file="$config"     --single-transaction --quick --no-tablespaces --skip-lock-tables --skip-add-locks     --no-create-info --skip-triggers --skip-add-drop-table "$database"     users likes artist_follows playlists playlist_tracks listening_profiles |
    age --encrypt --recipients-file "$recipients" --output "$tmp"
ln -- "$tmp" "$destination"
# Keep the newest successful backup if an older run failed; prune only after a new copy exists.
find "$root" -maxdepth 1 -type f -name 'openmusic-????????T??????Z.sql.age' -mmin +10080 -delete
