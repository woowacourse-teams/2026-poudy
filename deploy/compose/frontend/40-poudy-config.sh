#!/usr/bin/env bash
set -Eeuo pipefail

source /opt/poudy/frontend-site.sh
source /opt/poudy/frontend-certificate.sh

load_frontend_site /opt/poudy/frontend-site.env
upstream_pattern='^[A-Za-z0-9][A-Za-z0-9.-]*:[0-9]{1,5}$'
host_pattern='^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'

if [[ ! ${POUDY_BACKEND_UPSTREAM} =~ ${upstream_pattern} ]]; then
    echo 'POUDY_BACKEND_UPSTREAM must be a host:port' >&2
    exit 1
fi
if [[ ! ${POUDY_FRONTEND_INTERNAL_API_PORT} =~ ^[1-9][0-9]{0,4}$ ]] || (( POUDY_FRONTEND_INTERNAL_API_PORT > 65535 )); then
    echo 'POUDY_FRONTEND_INTERNAL_API_PORT must be a valid TCP port' >&2
    exit 1
fi
printf 'upstream poudy_backend { server %s; }\n' "${POUDY_BACKEND_UPSTREAM}" \
    > /etc/nginx/conf.d/00-backend.conf

case "${POUDY_NGINX_TLS}" in
    false)
        render_frontend_nginx_config /opt/poudy/ec2-frontend.conf /etc/nginx/conf.d/10-frontend.conf
        ;;
    true)
        certificate="$(frontend_site_cert_dir)/fullchain.pem"
        read -ra aliases <<< "${POUDY_SITE_ALIASES}"
        frontend_certificate_covers_hosts "${certificate}" "${POUDY_SITE_HOST}" ${aliases[@]+"${aliases[@]}"} || {
            echo 'Install a certificate covering the frontend hostname and aliases before enabling TLS' >&2
            exit 1
        }
        storybook=0
        if frontend_storybook_enabled "${certificate}"; then
            storybook=1
        fi
        render_frontend_nginx_config /opt/poudy/ec2-frontend-https.conf /etc/nginx/conf.d/10-frontend.conf "${storybook}"
        ;;
    *)
        echo 'POUDY_NGINX_TLS must be true or false' >&2
        exit 1
        ;;
esac

sed -i "s/listen 127\.0\.0\.1:8081;/listen 127.0.0.1:${POUDY_FRONTEND_INTERNAL_API_PORT};/" \
    /etc/nginx/conf.d/10-frontend.conf

if [[ -n ${POUDY_DATAHUB_UPSTREAM} ]]; then
    if [[ ${POUDY_NGINX_TLS} != true || ! ${POUDY_DATAHUB_UPSTREAM} =~ ${upstream_pattern} || ! ${POUDY_DATAHUB_HOST} =~ ${host_pattern} ]]; then
        echo 'Data Hub requires TLS, a valid hostname and a host:port upstream' >&2
        exit 1
    fi
    frontend_certificate_covers_hosts "/etc/letsencrypt/live/${POUDY_DATAHUB_HOST}/fullchain.pem" "${POUDY_DATAHUB_HOST}" || {
        echo 'Install the Data Hub certificate before enabling its proxy' >&2
        exit 1
    }
    sed -e "s/__POUDY_DATAHUB_HOST__/${POUDY_DATAHUB_HOST}/g" \
        -e "s/__POUDY_DATAHUB_UPSTREAM__/${POUDY_DATAHUB_UPSTREAM}/g" \
        /opt/poudy/datahub.conf > /etc/nginx/conf.d/20-datahub.conf
else
    rm -f /etc/nginx/conf.d/20-datahub.conf
fi

nginx -t
