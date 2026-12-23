#!/usr/bin/env bash
set -euo pipefail
umask 077

PROJECT_DIR="${PROJECT_DIR:-$PWD}"
BACKUP_ROOT="/var/backups/isad"
RECIPIENTS="/etc/isad-backup/recipients.txt"

cd "$PROJECT_DIR"

mkdir -p "$BACKUP_ROOT"

# Защита от одновременного запуска
exec 9>"$BACKUP_ROOT/.lock"
flock -n 9

STAMP=$(date -u +%Y%m%d-%H%M%S)
STAGE=$(mktemp -d "$BACKUP_ROOT/.partial-XXXXXXXX")
FINAL="$BACKUP_ROOT/$STAMP"

trap 'rm -rf -- "$STAGE"' EXIT

# База портала
docker compose exec -T db \
  pg_dump -U isad -d isad -Fc |
  age -R "$RECIPIENTS" -o "$STAGE/portal.dump.age"

# База помощника
docker compose exec -T db \
  pg_dump -U isad -d isad_assistant -Fc |
  age -R "$RECIPIENTS" -o "$STAGE/assistant.dump.age"

# Учебные материалы
tar -C work -czf - uploads |
  age -R "$RECIPIENTS" -o "$STAGE/uploads.tar.gz.age"

# Информация о версии
{
  date -u
  git -c safe.directory="$PROJECT_DIR" rev-parse HEAD
  echo "backup_mode=online"
} > "$STAGE/manifest.txt"

# Контрольные суммы
(
  cd "$STAGE"
  sha256sum *.age manifest.txt > SHA256SUMS
)

touch "$STAGE/COMPLETE"

test ! -e "$FINAL"
mv -T "$STAGE" "$FINAL"

echo "Backup completed: $FINAL"

# Remove completed backups older than 14 days
while IFS= read -r -d '' marker; do
  dir="${marker%/COMPLETE}"

  if [[ "$(basename "$dir")" =~ ^[0-9]{8}-[0-9]{6}$ ]] &&
     [[ "$dir" != "$FINAL" ]]; then

    rm -- "$dir/COMPLETE"

    rm -- "$dir/portal.dump.age" \
          "$dir/assistant.dump.age" \
          "$dir/uploads.tar.gz.age" \
          "$dir/manifest.txt" \
          "$dir/SHA256SUMS"

    rmdir -- "$dir"
    echo "Removed old backup: $dir"
  fi
done < <(
  find "$BACKUP_ROOT" -mindepth 2 -maxdepth 2 \
    -type f -name COMPLETE -mtime +13 -print0
)
