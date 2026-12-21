#!/bin/sh
set -eu

chown 10001:10001 /loki /var/tempo
config=/etc/poudy-prometheus/prometheus.yml

# Enable public probes only on the monitoring host responsible for these endpoints.
awk -v probe="${POUDY_PROBE_PUBLIC_ENDPOINTS}" '
  /^  - job_name:/ {
    skip = ($3 == "poudy_public_endpoints" && probe != "true")
  }
  !skip { print }
' /etc/prometheus/source.yml > "${config}.tmp"

if ! grep -q '^  - job_name: monitoring_node$' "${config}.tmp"; then
    cat >> "${config}.tmp" <<'YAML'
  - job_name: monitoring_node
    static_configs:
      - targets: ["node-exporter:9100"]
        labels:
          environment: monitoring
          service: monitoring-host
YAML
fi

mv "${config}.tmp" "${config}"
