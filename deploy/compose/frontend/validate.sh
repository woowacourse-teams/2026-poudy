#!/usr/bin/env bash
# Check a frontend that compose reports healthy before deploy.sh keeps it.
# The compose healthchecks only see that port 3000 opens and that Nginx answers
# /nginx-health. These requests go through Nginx the way visitors do: the home page,
# the public API, the internal API listener that server rendering uses, and one
# product page that the app renders with backend data on each request.
# Fixed settings (redirects, listeners, HTTP/2, sitemap visibility) are tested in CI.
# Usage: validate.sh production|staging   (run from deploy/compose/frontend)
set -Eeuo pipefail

fail() {
    echo "frontend validation failed: $*" >&2
    exit 1
}

[[ -f .env ]] || fail "${PWD}/.env is missing"
env_value() {
    sed -n "s/^$1=//p" .env | tail -n 1
}
tls="$(env_value POUDY_NGINX_TLS)"
internal_port="$(env_value POUDY_FRONTEND_INTERNAL_API_PORT)"
readonly internal_api="http://127.0.0.1:${internal_port:-8081}"

# The image carries the site settings it was built for. Read them as data, not as shell.
site="$(docker compose -f compose.yaml exec -T nginx cat /opt/poudy/frontend-site.env)" \
    || fail 'cannot read /opt/poudy/frontend-site.env from the nginx container'
site_host="$(sed -n 's/^POUDY_SITE_HOST=//p' <<< "${site}" | tail -n 1)"
[[ -n ${site_host} ]] || fail 'POUDY_SITE_HOST is missing from the image site settings'

curl_args=(--silent --show-error)
if [[ ${tls} == true ]]; then
    base_url="https://${site_host}"
    # Connect to this host's Nginx but keep the real name, so the certificate is verified.
    curl_args+=(--resolve "${site_host}:443:127.0.0.1")
else
    base_url='http://127.0.0.1'
fi
# curl --fail accepts redirects. Require a direct 200 from each endpoint.
probe() {
    local url="$1" timeout="${2:-15}" output="${3:-/dev/null}" status
    status="$(curl "${curl_args[@]}" --max-time "${timeout}" --output "${output}" \
        --write-out '%{http_code}' "${url}")" || return 1
    if [[ ${status} != 200 ]]; then
        echo "${url} returned HTTP ${status}, expected 200" >&2
        return 1
    fi
}

ready=0
for _ in {1..24}; do
    if probe "${base_url}/nginx-health" \
        && probe "${base_url}/" \
        && probe "${base_url}/api/categories" \
        && probe "${internal_api}/api/categories" 10; then
        ready=1
        break
    fi
    sleep 5
done
[[ ${ready} -eq 1 ]] \
    || fail "the home page, ${base_url}/api/categories or ${internal_api}/api/categories did not answer"

# Take a product that exists in this environment's catalog.
products="$(mktemp)"
trap 'rm -f "${products}"' EXIT
probe "${internal_api}/api/products?size=1" 10 "${products}" || fail 'cannot fetch products'
product_id="$(jq --exit-status '.items[0].id' "${products}")" || fail 'cannot read a product id from the API'
probe "${base_url}/products/${product_id}" || fail "product page /products/${product_id} did not render"

echo "frontend validation passed on ${base_url} (product ${product_id})"
