#!/usr/bin/env bash
set -euo pipefail
umask 077

BACKUP="${1:?Specify backup directory}"
KEY="$HOME/.config/isad-backup/identity.txt"

CONTAINER="isad-dr-$(date +%Y%m%d-%H%M%S)-$$"
IMAGE="postgres:16-alpine"

# Проверка окружения
test "$(uname -s)" = "Darwin"
test -f "$KEY"
test -f "$BACKUP/COMPLETE"

d() {
    docker --context desktop-linux "$@"
}

# Проверка целостности
echo "[1/6] Checking backup integrity"

(
    cd "$BACKUP"
    shasum -a 256 -c SHA256SUMS
)

d image inspect "$IMAGE" >/dev/null 2>&1 ||
    d pull "$IMAGE"

START=$(date +%s)

# Изолированный PostgreSQL
echo "[2/6] Starting isolated PostgreSQL"

CID=$(d run -d \
    --name "$CONTAINER" \
    --network none \
    -e POSTGRES_USER=isad \
    -e POSTGRES_DB=postgres \
    -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" \
    "$IMAGE")

cleanup() {
    d rm -fv "$CID" >/dev/null
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

READY=0

for i in {1..90}; do
    if d exec "$CID" pg_isready \
        -h 127.0.0.1 -U isad -d postgres \
        >/dev/null 2>&1; then
        READY=1
        break
    fi
    sleep 1
done

test "$READY" -eq 1

d exec "$CID" createdb -U isad isad
d exec "$CID" psql -U isad -d postgres \
    -v ON_ERROR_STOP=1 \
    -c "CREATE ROLE isad_assistant LOGIN;"

d exec "$CID" createdb -U isad -O isad_assistant isad_assistant

# База портала
echo "[3/6] Restoring portal database"

age -d -i "$KEY" "$BACKUP/portal.dump.age" |
    d exec -i "$CID" pg_restore \
        -U isad -d isad \
        --exit-on-error --single-transaction

# База помощника
echo "[4/6] Restoring assistant database"

age -d -i "$KEY" "$BACKUP/assistant.dump.age" |
    d exec -i "$CID" pg_restore \
        -U isad -d isad_assistant \
        --exit-on-error --single-transaction

# Учебные материалы
echo "[5/6] Restoring uploaded files"

d exec "$CID" mkdir -p /tmp/isad-restore

age -d -i "$KEY" "$BACKUP/uploads.tar.gz.age" |
    d exec -i "$CID" tar -xzf - -C /tmp/isad-restore

# Проверка данных
echo "[6/6] Verifying restored data"

d exec "$CID" psql -X -v ON_ERROR_STOP=1 \
    -U isad -d isad -c "
    SELECT count(*) AS users FROM users;
    SELECT count(*) AS files FROM stored_files;
"

d exec "$CID" psql -X -v ON_ERROR_STOP=1 \
    -U isad -d isad_assistant -c "
    SELECT count(*) AS documents FROM documents;
    SELECT count(*) AS chunks FROM chunks;
    SELECT count(*) AS embeddings FROM chunk_embeddings;
"

echo "Restored physical files:"
d exec "$CID" sh -c \
    'find /tmp/isad-restore/uploads -type f | wc -l'

END=$(date +%s)

echo "Restore completed successfully"
echo "Recovery time: $((END - START)) seconds"
