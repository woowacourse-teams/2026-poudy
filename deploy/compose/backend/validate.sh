#!/usr/bin/env bash
# Check a backend that compose reports healthy before deploy.sh keeps it.
# Actuator health only says that the app and DB connection are up. These calls also
# need the catalog data and the search views and functions from search.sql.
# Usage: validate.sh production|staging   (run from deploy/compose/backend)
set -Eeuo pipefail

fail() {
    echo "backend validation failed: $*" >&2
    exit 1
}

[[ -f .env ]] || fail "${PWD}/.env is missing"
bind_ip="$(sed -n 's/^POUDY_BACKEND_BIND_IP=//p' .env | tail -n 1)"
readonly BASE_URL="http://${bind_ip:-127.0.0.1}:8080"

# GET path and require a 200 JSON body whose items array is not empty.
require_items() {
    local path="$1" label="$2" body
    body="$(curl --fail --silent --show-error --max-time 10 "${BASE_URL}${path}")" \
        || fail "${label} request failed: ${path}"
    jq --exit-status '.items | type == "array" and length > 0' <<< "${body}" > /dev/null \
        || fail "${label} returned no items: ${path}"
}

ready=0
for _ in {1..12}; do
    if curl --fail --silent --max-time 5 --output /dev/null "${BASE_URL}/api/categories"; then
        ready=1
        break
    fi
    sleep 5
done
[[ ${ready} -eq 1 ]] || fail "public API did not answer on ${BASE_URL}"

require_items /api/categories 'categories (catalog data)'
# 토너 / 글리: common terms that the catalog always matches.
require_items '/api/products?keyword=%ED%86%A0%EB%84%88&size=1' 'product search'
require_items '/api/products/suggestions?keyword=%ED%86%A0%EB%84%88' 'product suggestions'
require_items '/api/ingredients/suggestions?keyword=%EA%B8%80%EB%A6%AC' 'ingredient suggestions'

echo "backend validation passed on ${BASE_URL}"
