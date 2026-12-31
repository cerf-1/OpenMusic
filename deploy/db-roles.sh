#!/bin/sh
# Run as the MariaDB administrator inside the local container.
set -eu

validate_name() {
    case "$1" in
        ''|*[!a-zA-Z0-9_]*) exit 2 ;;
    esac
}

sql_string() {
    printf '%s' "$1" | sed "s/'/''/g"
}

db=${MARIADB_DATABASE:?}
api=${OPENMUSIC_DB_USER:?}
migrate=${OPENMUSIC_MIGRATION_USER:?}
backup=${OPENMUSIC_BACKUP_USER:?}
host=${OPENMUSIC_DB_CLIENT_HOST:?}
for name in "$db" "$api" "$migrate" "$backup"; do validate_name "$name"; done
case "$host" in ''|*[!0-9.]*) exit 2 ;; esac
if [ "$api" = "$migrate" ] || [ "$api" = "$backup" ] || [ "$migrate" = "$backup" ]; then
    echo 'OpenMusic database roles must have distinct names' >&2
    exit 2
fi
for name in "$api" "$migrate" "$backup"; do test "$name" != root; done

mariadb_root() {
    MYSQL_PWD="${MARIADB_ROOT_PASSWORD:?}" mariadb --protocol=socket -uroot "$@"
}

api_grants() {
    printf 'GRANT SELECT, INSERT, UPDATE ON `%s`.users TO '\''%s'\''@'\''%s'\'';\n' "$db" "$api" "$1"
    for table in sessions oauth_states likes artist_follows playlists playlist_tracks listening_profiles home_recommendations; do
        case "$table" in
            sessions|oauth_states|playlists) privileges='SELECT, INSERT, DELETE' ;;
            playlist_tracks) privileges='SELECT, INSERT' ;;
            home_recommendations) privileges='SELECT, INSERT, UPDATE' ;;
            *) privileges='SELECT, INSERT, UPDATE, DELETE' ;;
        esac
        printf 'GRANT %s ON `%s`.`%s` TO '\''%s'\''@'\''%s'\'';\n' "$privileges" "$db" "$table" "$api" "$1"
    done
}

case "${1:-bootstrap}" in
bootstrap)
    for password in "${OPENMUSIC_DB_PASSWORD:?}" "${OPENMUSIC_MIGRATION_PASSWORD:?}" "${OPENMUSIC_BACKUP_PASSWORD:?}"; do
        if [ "$(printf '%s' "$password" | wc -l)" -ne 0 ]; then exit 2; fi
    done
    mariadb_root <<SQL
SET SESSION sql_mode='NO_BACKSLASH_ESCAPES';
CREATE DATABASE IF NOT EXISTS \`$db\` CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS '$api'@'$host';
CREATE USER IF NOT EXISTS '$migrate'@'$host';
CREATE USER IF NOT EXISTS '$backup'@'$host';
ALTER USER '$api'@'$host' IDENTIFIED BY '$(sql_string "$OPENMUSIC_DB_PASSWORD")';
ALTER USER '$migrate'@'$host' IDENTIFIED BY '$(sql_string "$OPENMUSIC_MIGRATION_PASSWORD")';
ALTER USER '$backup'@'$host' IDENTIFIED BY '$(sql_string "$OPENMUSIC_BACKUP_PASSWORD")';
GRANT SELECT, INSERT, CREATE, ALTER, INDEX, REFERENCES ON \`$db\`.* TO '$migrate'@'$host';
SQL
    ;;
grant)
    # Run after migrations so grants can be restricted to the actual tables.
    {
        api_grants "$host"
        for table in users likes artist_follows playlists playlist_tracks listening_profiles; do
            printf 'GRANT SELECT ON `%s`.`%s` TO '\''%s'\''@'\''%s'\'';\n' "$db" "$table" "$backup" "$host"
        done
    } | mariadb_root
    ;;
grant-backend)
    backend_host=${OPENMUSIC_DB_BACKEND_HOST:?}
    case "$backend_host" in ''|*[!0-9.]*) exit 2 ;; esac
    test "$backend_host" != "$host"
    {
        cat <<SQL
SET SESSION sql_mode='NO_BACKSLASH_ESCAPES';
CREATE USER IF NOT EXISTS '$api'@'$backend_host';
ALTER USER '$api'@'$backend_host' IDENTIFIED BY '$(sql_string "$OPENMUSIC_DB_PASSWORD")';
SQL
        api_grants "$backend_host"
    } | mariadb_root
    ;;
*) exit 2 ;;
esac
