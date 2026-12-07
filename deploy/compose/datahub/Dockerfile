FROM node:22-bookworm-slim AS ui
WORKDIR /build
COPY poudy-data-pipeline/package.json poudy-data-pipeline/package-lock.json ./
RUN npm ci
COPY poudy-data-pipeline/web ./web
COPY poudy-data-pipeline/vite.config.mjs poudy-data-pipeline/components.json ./
RUN npm run build && test -s ui/dist/index.html

FROM python:3.11-slim-bookworm
WORKDIR /opt/poudy-datahub/poudy-data-pipeline
# Catalog releases call psql and pg_dump against PostgreSQL 18.
RUN install -d /usr/share/keyrings \
    && python -c 'from urllib.request import urlretrieve; urlretrieve("https://www.postgresql.org/media/keys/ACCC4CF8.asc", "/usr/share/keyrings/postgresql.asc")' \
    && printf '%s\n' 'deb [signed-by=/usr/share/keyrings/postgresql.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' \
        > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-18 \
    && rm -rf /var/lib/apt/lists/*
COPY poudy-data-pipeline/requirements-*.txt ./
RUN pip install --no-cache-dir -r requirements-pipeline.txt -r requirements-images.txt \
        -r requirements-operations.txt -r requirements-api.txt \
    && pip check \
    && groupadd --gid 10001 datahub \
    && useradd --uid 10001 --gid datahub --no-create-home datahub \
    && install -d -m 0750 -o datahub -g datahub /var/lib/poudy-datahub
COPY poudy-data-pipeline/src ./src
COPY poudy-data-pipeline/config ./config
COPY poudy-data-pipeline/schemas ./schemas
COPY poudy-data-pipeline/scripts ./scripts
COPY --from=ui /build/ui/dist ./ui/dist
ENV PYTHONPATH=/opt/poudy-datahub/poudy-data-pipeline/src \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
USER datahub
ENTRYPOINT ["python", "-m", "poudy_pipeline.control_api"]
