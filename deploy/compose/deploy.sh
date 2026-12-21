#!/usr/bin/env bash
# Switch one role on this host to a new image tag. If the containers do not become
# healthy, put the previous tag back and fail so that the next stage does not run.
# Usage: deploy.sh backend|frontend production|staging TAG
set -Eeuo pipefail

usage() {
    echo "Usage: $0 backend|frontend production|staging TAG" >&2
    exit 2
}

[[ $# -eq 3 ]] || usage
role="$1"
environment="$2"
tag="$3"
[[ ${role} =~ ^(backend|frontend)$ ]] || usage
[[ ${environment} =~ ^(production|staging)$ ]] || usage
[[ ${tag} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || usage
export AWS_REGION="${AWS_REGION:-ap-northeast-2}"

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/${role}"
[[ -f .env ]] || {
    echo "${PWD}/.env is missing. Set up the host with deploy/compose/README.md first." >&2
    exit 1
}

case "${role}" in
    backend)
        image_vars=(POUDY_BACKEND_IMAGE)
        services=(backend)
        ;;
    frontend)
        image_vars=(POUDY_FRONTEND_IMAGE POUDY_NGINX_IMAGE)
        services=(frontend nginx)
        ;;
esac

# Hosts that also run Alloy keep it in the same project.
compose=(docker compose -f compose.yaml)
if grep -q '^POUDY_ALLOY_CONFIG=' .env; then
    compose+=(-f ../monitoring/alloy.compose.yaml)
fi

current_image() {
    sed -n "s/^$1=//p" .env | tail -n 1
}

registry=""
for var in "${image_vars[@]}"; do
    image="$(current_image "${var}")"
    [[ ${image} == *.dkr.ecr.*/*:* ]] || {
        echo "${var} in .env must be an ECR image with a tag: ${image:-<empty>}" >&2
        exit 1
    }
    registry="${image%%/*}"
done

cp .env .env.previous
previous_image="$(current_image "${image_vars[0]}")"
backend_env_param="/poudy/${environment}/backend/env"
if [[ ${role} == backend ]]; then
    # The backend settings live in Parameter Store. Refresh them so that each deployment
    # starts from the stored values, and keep the previous file for the rollback.
    env_file="$(sed -n 's/^POUDY_BACKEND_ENV_FILE=//p' .env | tail -n 1)"
    env_file="${env_file:-.env.backend}"
    cp "${env_file}" "${env_file}.previous"
    (
        umask 077
        aws ssm get-parameter --name "${backend_env_param}" --with-decryption \
            --query Parameter.Value --output text > "${env_file}.next"
    )
    mv "${env_file}.next" "${env_file}"
fi

for var in "${image_vars[@]}"; do
    image="$(current_image "${var}")"
    # A rollback or a manual pin can leave an image digest (repo@sha256:...) here.
    repository="${image%@*}"
    [[ ${repository} == "${image}" ]] && repository="${image%:*}"
    sed -i "s#^${var}=.*#${var}=${repository}:${tag}#" .env
done

aws ecr get-login-password | docker login --username AWS --password-stdin "${registry}" > /dev/null
"${compose[@]}" config --quiet

echo "Deploying ${role} ${environment}: ${previous_image##*[:@]} -> ${tag}"
if "${compose[@]}" pull --quiet "${services[@]}" \
    && "${compose[@]}" up -d --wait --wait-timeout 300 "${services[@]}"; then
    "${compose[@]}" ps --format '{{.Service}} {{.Image}} {{.Status}}' "${services[@]}"
    docker image prune --force --filter "until=168h" > /dev/null
    exit 0
fi

echo "The new containers did not become healthy. Restoring ${previous_image##*:}." >&2
"${compose[@]}" logs --tail 80 "${services[@]}" >&2 || true
cp .env.previous .env
if [[ ${role} == backend ]]; then
    cp "${env_file}.previous" "${env_file}"
fi
"${compose[@]}" up -d --wait --wait-timeout 300 "${services[@]}"
"${compose[@]}" ps --format '{{.Service}} {{.Image}} {{.Status}}' "${services[@]}" >&2
exit 1
