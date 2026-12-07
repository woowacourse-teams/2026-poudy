#!/usr/bin/env bash
set -Eeuo pipefail

compose_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd -- "${compose_dir}/../.." && pwd)"

usage() {
    echo "Usage: $0 backend TAG | frontend TAG production|staging | datahub TAG PRIVATE_REPO REVISION" >&2
    exit 2
}

[[ $# -ge 2 ]] || usage
role="$1"
tag="$2"
[[ ${tag} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || usage
platform="${POUDY_PLATFORM:-linux/arm64}"
context="$(mktemp -d)"
trap 'rm -rf -- "${context}"' EXIT

case "${role}" in
    backend)
        [[ $# -eq 2 ]] || usage
        if [[ -n "${POUDY_BACKEND_JAR:-}" ]]; then
            cp "${POUDY_BACKEND_JAR}" "${context}/app.jar"
        else
            (cd "${repo}/server" && ./gradlew bootJar --no-daemon)
            shopt -s nullglob
            jars=()
            for jar in "${repo}"/server/build/libs/*.jar; do
                [[ "${jar}" == *-plain.jar ]] || jars+=("${jar}")
            done
            [[ ${#jars[@]} -eq 1 ]] || {
                echo 'Select one Spring Boot JAR with POUDY_BACKEND_JAR' >&2
                exit 1
            }
            cp "${jars[0]}" "${context}/app.jar"
        fi
        docker build --platform "${platform}" --tag "poudy-backend:${tag}" \
            -f "${repo}/deploy/docker/backend/Dockerfile" "${context}"
        ;;
    frontend)
        [[ $# -eq 3 && "$3" =~ ^(production|staging)$ ]] || usage
        environment="$3"
        for target in frontend nginx; do
            docker build --platform "${platform}" --target "${target}" \
                --tag "poudy-${target}-${environment}:${tag}" \
                --build-arg "POUDY_FRONTEND_ENVIRONMENT=${environment}" \
                --build-arg POUDY_FRONTEND_BUILD_API_URL \
                --build-arg NEXT_PUBLIC_POSTHOG_KEY --build-arg NEXT_PUBLIC_POSTHOG_HOST \
                --build-arg NEXT_PUBLIC_GA_MEASUREMENT_ID \
                -f "${compose_dir}/frontend/Dockerfile" "${repo}"
        done
        ;;
    datahub)
        [[ $# -eq 4 ]] || usage
        private_repo="$3"
        revision="$(git -C "${private_repo}" rev-parse --verify --end-of-options "$4^{commit}")"
        # Only committed runtime inputs go into this context. The checkout may also
        # contain local datasets and secrets that do not belong in the image.
        git -C "${private_repo}" archive --format=tar "${revision}" -- \
            poudy-data-pipeline/{src,config,schemas,scripts,web,components.json,package.json,package-lock.json,vite.config.mjs,requirements-api.txt,requirements-pipeline.txt,requirements-images.txt,requirements-operations.txt} \
            | tar -xf - -C "${context}"
        docker build --platform "${platform}" --tag "poudy-datahub:${tag}" \
            --label "org.opencontainers.image.revision=${revision}" \
            -f "${compose_dir}/datahub/Dockerfile" "${context}"
        ;;
    *)
        usage
        ;;
esac
