#!/bin/bash
set -eu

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

exit "$failed"
