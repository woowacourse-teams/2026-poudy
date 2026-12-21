#!/bin/sh
set -eu

: "${POUDY_METRICS_WRITE_URL:?set POUDY_METRICS_WRITE_URL}"
if grep -q 'POUDY_LOGS_WRITE_URL' /etc/alloy/source.alloy; then
    : "${POUDY_LOGS_WRITE_URL:?set POUDY_LOGS_WRITE_URL}"
fi
if grep -q 'POUDY_TRACES_WRITE_URL' /etc/alloy/source.alloy; then
    : "${POUDY_TRACES_WRITE_URL:?set POUDY_TRACES_WRITE_URL}"
fi

# Keep each host's relabeling, scrape targets and log filters. Read the backend
# container via its journald tag and the host's metrics through /host/root.
sed -e 's@_SYSTEMD_UNIT=poudy-backend\.service@SYSLOG_IDENTIFIER=poudy-backend@g' \
    /etc/alloy/source.alloy | awk '
        /^prometheus[.]exporter[.]unix / { print; print "  rootfs_path = \"/host/root\""; next }
        { print }
    ' > /tmp/poudy.alloy

exec /bin/alloy run --storage.path=/var/lib/alloy \
    --server.http.listen-addr=127.0.0.1:12345 /tmp/poudy.alloy
