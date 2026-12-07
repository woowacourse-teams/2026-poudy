#!/bin/sh
set -eu

: "${POUDY_METRICS_WRITE_URL:?set POUDY_METRICS_WRITE_URL}"
if grep -q 'logs-write[.]poudy[.]site' /etc/alloy/source.alloy; then
    : "${POUDY_LOGS_WRITE_URL:?set POUDY_LOGS_WRITE_URL}"
fi
if grep -q 'traces-write[.]poudy[.]site' /etc/alloy/source.alloy; then
    : "${POUDY_TRACES_WRITE_URL:?set POUDY_TRACES_WRITE_URL}"
fi

# Keep each host's relabeling, scrape targets and log filters. Select the new
# receivers at runtime and read the backend container via its journald tag.
sed -e 's@"https://metrics-write\.poudy\.site/api/v1/write"@sys.env("POUDY_METRICS_WRITE_URL")@g' \
    -e 's@"https://logs-write\.poudy\.site/loki/api/v1/push"@sys.env("POUDY_LOGS_WRITE_URL")@g' \
    -e 's@"https://traces-write\.poudy\.site"@sys.env("POUDY_TRACES_WRITE_URL")@g' \
    -e 's@_SYSTEMD_UNIT=poudy-backend\.service@SYSLOG_IDENTIFIER=poudy-backend@g' \
    /etc/alloy/source.alloy | awk '
        /^prometheus[.]exporter[.]unix / { print; print "  rootfs_path = \"/host/root\""; next }
        { print }
    ' > /tmp/poudy.alloy

exec /bin/alloy run --storage.path=/var/lib/alloy \
    --server.http.listen-addr=127.0.0.1:12345 /tmp/poudy.alloy
