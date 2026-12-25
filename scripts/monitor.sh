#!/bin/bash
set -euo pipefail

failed=0

check() {
    if [ "$2" = "$3" ]; then
        echo "level=INFO check=$1 status=OK value=$2"
    else
        echo "level=ERROR check=$1 status=FAIL value=$2"
        failed=1
    fi
}

for service in app assistant db; do
    state=$(docker inspect \
        --format '{{.State.Health.Status}}' \
        "isad-platform-${service}-1" 2>/dev/null || true)

    check "$service" "${state:-missing}" healthy
done

frontend=$(curl -s --max-time 5 -o /dev/null \
    -w '%{http_code}' http://127.0.0.1:5173/ || true)

backend=$(curl -s --max-time 5 -o /dev/null \
    -w '%{http_code}' http://127.0.0.1:3000/api/me || true)

check frontend "$frontend" 200
check backend "$backend" 401

disk=$(df -P / | awk 'NR==2 {gsub(/%/,"",$5); print $5}')

if [ "$disk" -ge 85 ]; then
    echo "level=WARN check=disk usage=${disk}%"
    failed=1
else
    echo "level=INFO check=disk usage=${disk}%"
fi

memory=$(awk '
    /MemTotal:/ {total=$2}
    /MemAvailable:/ {available=$2}
    END {printf "%d", available/total*100}
' /proc/meminfo)

if [ "$memory" -lt 15 ]; then
    echo "level=WARN check=memory available=${memory}%"
    failed=1
else
    echo "level=INFO check=memory available=${memory}%"
fi


backup_root="${ISAD_BACKUP_ROOT:-/var/backups/isad}"

if latest=$(find "$backup_root" \
    -mindepth 2 -maxdepth 2 \
    -type f -name COMPLETE \
    -path "$backup_root/20??????-??????/COMPLETE" \
    -printf '%T@\n' | sort -nr | sed -n '1p') &&
    [ -n "$latest" ]; then

    age_seconds=$(($(date +%s) - ${latest%%.*}))

    if [ "$age_seconds" -gt 108000 ] || [ "$age_seconds" -lt 0 ]; then
        echo "level=ERROR check=backup status=FAIL age_seconds=$age_seconds"
        failed=1
    else
        echo "level=INFO check=backup status=OK age_seconds=$age_seconds"
    fi
else
    echo "level=ERROR check=backup status=FAIL value=missing"
    failed=1
fi

exit "$failed"
