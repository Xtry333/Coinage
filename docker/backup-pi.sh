#!/bin/sh
set -eu
umask 077

# Work from the deployment folder, even when invoked from another directory.
CDPATH= cd -- "$(dirname -- "$0")"

for command in docker zip; do
    if ! command -v "$command" >/dev/null 2>&1; then
        echo "Missing $command. Install Docker with Compose and zip before backing up." >&2
        exit 1
    fi
done

if [ ! -f .env ] || [ ! -f compose.yaml ]; then
    echo "Missing .env or compose.yaml in the deployment folder." >&2
    exit 1
fi
if [ ! -d ./data ] || [ -L ./data ]; then
    echo "Missing data directory, or data is a symbolic link. Back up the actual deployment's data directory." >&2
    exit 1
fi
if [ -L ./backup ]; then
    echo "Refusing to write backups through a symbolic link at ./backup." >&2
    exit 1
fi

compose() {
    docker compose --env-file ./.env -f ./compose.yaml "$@"
}

compose config --quiet
archive="./backup/CoinageData-$(date +%Y-%m-%d).zip"
if [ -e "$archive" ] || [ -L "$archive" ]; then
    echo "Backup already exists: $archive. Move it aside before making another backup today." >&2
    exit 1
fi

mkdir -p ./backup
# One backup at a time: another run must not restart containers during our ZIP.
if ! mkdir ./backup/.coinage-data.lock; then
    echo "Another backup may be running. If not, remove the stale ./backup/.coinage-data.lock directory." >&2
    exit 1
fi

temporary=
running_services=
cleanup() {
    status=$?
    trap - 0 HUP INT TERM
    set +e
    if [ -n "$running_services" ]; then
        echo "Restarting the previously running services..."
        # Compose service names cannot contain whitespace; split the saved list.
        if ! compose start $running_services; then
            echo "Could not restart all services. Run docker compose start from the deployment folder." >&2
            status=1
        fi
    fi
    if [ -n "$temporary" ]; then
        rm -f "$temporary/data.zip"
        rmdir "$temporary"
    fi
    rmdir ./backup/.coinage-data.lock
    exit "$status"
}
trap cleanup 0
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

temporary=$(mktemp -d ./backup/.coinage-data.XXXXXX)
# Refuse unstable/paused containers rather than silently omit their running state.
unstable_services=$(compose ps --services --status paused --status restarting)
if [ -n "$unstable_services" ]; then
    echo "Paused or restarting services found. Stabilize the deployment before backing up." >&2
    exit 1
fi
running_services=$(compose ps --services --status running)
if [ -n "$running_services" ]; then
    echo "Stopping the deployment for a consistent data backup..."
    compose stop --timeout 60
fi
remaining_services=$(compose ps --services --status running)
if [ -n "$remaining_services" ]; then
    echo "Services are still running; refusing to archive live PostgreSQL files." >&2
    exit 1
fi

echo "Archiving ./data (including PostgreSQL and receipt uploads)..."
# -MM fails on unreadable files; -y preserves symlinks instead of following them.
# Naming the directory rather than data/* also includes hidden files.
zip -q -r -y -MM "$temporary/data.zip" data

# A hard link publishes the completed ZIP without overwriting a concurrent file.
ln -T "$temporary/data.zip" "$archive"
# sudo is normally needed to read PostgreSQL files. Let its invoking user
# download the private archive without changing ownership of any source data.
if [ -n "${SUDO_UID:-}" ] && [ -n "${SUDO_GID:-}" ]; then
    chown "$SUDO_UID:$SUDO_GID" ./backup "$archive"
fi
echo "Backup created: $archive"
