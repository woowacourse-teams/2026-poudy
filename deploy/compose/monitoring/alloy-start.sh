#!/bin/sh
set -eu

: "${POUDY_METRICS_WRITE_URL:?set POUDY_METRICS_WRITE_URL}"
if grep -q 'POUDY_LOGS_WRITE_URL' /etc/alloy/source.alloy; then
    : "${POUDY_LOGS_WRITE_URL:?set POUDY_LOGS_WRITE_URL}"
fi
if grep -q 'POUDY_TRACES_WRITE_URL' /etc/alloy/source.alloy; then
    : "${POUDY_TRACES_WRITE_URL:?set POUDY_TRACES_WRITE_URL}"
fi

exec /bin/alloy run --storage.path=/var/lib/alloy \
    --server.http.listen-addr=127.0.0.1:12345 /etc/alloy/source.alloy
