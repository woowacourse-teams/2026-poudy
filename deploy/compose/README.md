# EC2용 Docker Compose 배포

새 Linux EC2에서 역할마다 이 저장소의 Compose 구성을 실행합니다. 운영과 스테이징은 각자의 프론트·백엔드·DB 호스트에서 같은 구성을 사용합니다. Docker Engine과 Compose 2.30 이상이 필요합니다.

## 이미지 빌드와 전달

저장소 루트에서 실행합니다. 기본 아키텍처는 현재 EC2와 같은 `linux/arm64`입니다. x86 EC2용을 빌드할 때는 `POUDY_PLATFORM=linux/amd64`를 지정합니다.

```sh
tag=$(git rev-parse --short HEAD)
deploy/compose/build-images.sh backend "$tag"
deploy/compose/build-images.sh frontend "$tag" staging
deploy/compose/build-images.sh frontend "$tag" production
deploy/compose/build-images.sh datahub "$tag" /path/to/poudy-private origin/main
```

백엔드 이미지는 기존 Spring Boot Dockerfile을 사용합니다. Java 21로 `bootJar`를 빌드하거나, 기존 산출물을 `POUDY_BACKEND_JAR`로 전달합니다. 프론트는 대상 Linux 아키텍처에서 Next.js와 Storybook을 기존 스크립트로 빌드합니다. 빌드에 쓰는 API는 기본값이 해당 환경의 공개 API입니다. 다른 검증용 API를 쓸 때는 `POUDY_FRONTEND_BUILD_API_URL`을 지정합니다. 브라우저가 사용하는 도메인은 기존 `deploy/config/frontend-site-*.env`에서 정합니다. PostHog와 GA를 유지하려면 기존 배포와 같은 `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `NEXT_PUBLIC_GA_MEASUREMENT_ID`를 빌드 환경에 넣습니다.

Data Hub는 비공개 저장소의 지정 커밋에서 FastAPI 코드, Vite UI, 설정과 스키마만 가져와 빌드합니다. 현재 EC2는 수동 패치를 포함할 수 있으므로 운영과 동일한 버전이 필요하면 배포 기록의 커밋과 파일을 대조합니다. 이미지는 권한을 제한한 레지스트리 또는 `docker save`와 `docker load`로 전달합니다. Data Hub 이미지는 비공개로 취급합니다. 배포할 때는 실제 이미지 태그를 지정하고 소스가 바뀌면 새 태그를 사용합니다.

## 시작 순서

각 EC2에서 실행할 디렉터리로 이동해 `.env.example`을 `.env`로 복사하고 필요한 값을 채웁니다. 아래 순서에서 모니터링은 먼저 독립적으로 띄울 수 있습니다.

| 역할 | 실행 디렉터리 | 설정 |
| --- | --- | --- |
| PostgreSQL | `deploy/compose/database` | 운영은 `poudy_prod`, 스테이징은 `poudy_staging`으로 지정합니다. 초기 관리자 비밀번호 파일을 준비하고 백엔드와 Data Hub가 접속할 EC2의 사설 IPv4를 설정합니다. |
| 백엔드 | `deploy/compose/backend` | `deploy/config/backend.env.example`을 이 디렉터리의 `.env.backend`로 복사하고 DB 접속 정보, `POUDY_DB_STATEMENT_TIMEOUT_MS`, OAuth, 이미지 버킷과 관련 설정을 넣습니다. 스테이징은 `prod,staging` 프로필을 씁니다. |
| 프론트 | `deploy/compose/frontend` | 해당 환경의 Next.js와 Nginx 이미지, 백엔드 사설 IPv4 또는 사설 DNS와 포트를 지정합니다. |
| Data Hub | `deploy/compose/datahub` | Data Hub의 사설 IPv4, Nginx가 연결할 때 쓰는 프론트 EC2의 사설 IPv4, 서비스 호스트 이름을 지정합니다. `.env.admin`에 `POUDY_DATA_HUB_ADMIN_PASSWORD_HASH`를 비롯한 관리자 설정을 넣고, 서비스 DB 연결과 적용 옵션은 `.env.service-db`에 둡니다. |
| 모니터링 | `deploy/compose/monitoring` | Grafana 관리자 비밀번호 파일과 Discord webhook 주소 파일(`.env.discord-webhook`)을 준비합니다. 컨테이너 사용자 UID 472가 두 파일을 읽을 수 있도록 호스트에서 소유자와 권한을 설정합니다. |

PostgreSQL과 Grafana 비밀번호 파일에는 값만 한 줄로 적습니다. 백엔드와 Data Hub의 서비스 환경 파일은 값의 `$`를 그대로 전달하므로 해시에 따옴표를 덧붙이지 않습니다. AWS API를 부르는 서비스에는 새 계정에서 필요한 권한만 가진 EC2 역할을 붙입니다. 백엔드와 Data Hub는 호스트 네트워크로 EC2 메타데이터에 접근할 수 있습니다.

인바운드는 프론트의 80·443과 필요한 사설 경로를 허용합니다. 백엔드와 Data Hub의 8080은 프론트만, PostgreSQL의 5432는 해당 환경의 백엔드와 Data Hub만 연결할 수 있게 설정합니다.

각 디렉터리에서 같은 명령으로 실행합니다.

```sh
docker compose config --quiet
docker compose up -d --wait
docker compose ps
```

- **DB와 백엔드**. PostgreSQL 18의 데이터는 `pgdata`, 백엔드 로그인 세션은 `sessions` 볼륨에 저장합니다. 새 PostgreSQL은 빈 DB와 초기 관리자만 준비합니다. 서비스 계정·권한과 운영 데이터는 복원 단계에서 준비합니다. 공식 이미지는 JIT가 켜져 있어 제품 검색 함수가 백엔드의 쿼리 제한 시간을 넘으므로, Compose에서 `jit=off`로 시작합니다. 명령행 설정이라 `ALTER SYSTEM`으로 바꿔도 적용되지 않습니다. 기본 DB 연결은 사설망 TCP를 사용합니다. JDBC에 `sslmode=require`를 쓸 환경에서는 PostgreSQL에 TLS 인증서와 설정도 적용합니다. Actuator는 백엔드에서만 `http://127.0.0.1:8081/actuator/health`로 접근할 수 있습니다.
- **프론트**. HTTP로 먼저 `/nginx-health`, `/categories`, `/api/categories`를 확인합니다. Next.js의 런타임 API는 기존과 같이 Nginx의 로컬 전용 포트 `8081`을 사용합니다. HTTPS를 켜려면 `letsencrypt` 볼륨에 기존 Nginx 템플릿이 사용하는 인증서와 키를 준비하고 `POUDY_NGINX_TLS=true`로 설정합니다. Certbot 서비스는 `certificate` 프로필로 필요할 때 실행할 수 있습니다. Storybook 도메인까지 인증서에 포함하면 HTTPS로 제공합니다. Data Hub를 연결할 호스트에서 Hub 인증서를 준비하고 `POUDY_DATAHUB_UPSTREAM`을 지정합니다. 메모리가 1GiB인 호스트라 Compose에서 Next.js 프로세스에 `MALLOC_ARENA_MAX=2`를 넣어 메모리 할당 영역(arena) 수를 제한합니다. 호스트에는 512MiB 이상의 swap을 따로 만듭니다.
- **Data Hub**. 실제 SQLite와 관련 파일은 `hub-state` 볼륨에 넣을 자리를 마련했습니다. API는 SQLite 파일이 준비된 뒤 시작합니다. 빈 데이터로 기동만 검증하려면 아래 명령을 테스트 볼륨에서 한 번 실행합니다. 관리자 인증을 확인하려면 신뢰한 Nginx를 거쳐 로그인 화면과 `/api/auth/session`을 확인합니다.
- **모니터링**. Grafana는 EC2의 `127.0.0.1:3000`에서 확인합니다. Prometheus, Loki, Tempo는 Compose 네트워크에서 요청을 받습니다. Loki 로그는 모니터링 호스트의 로컬 볼륨에 보관합니다. 공개 경로 모니터링은 `POUDY_PROBE_PUBLIC_ENDPOINTS=true`를 설정하고 `docker compose up -d`와 `docker compose restart prometheus`로 반영합니다.

한 호스트에서 프론트와 백엔드를 함께 시험할 때는 프론트의 `POUDY_FRONTEND_INTERNAL_API_PORT`를 빈 포트로 지정합니다. 백엔드는 Actuator에 `8081`을 사용합니다.

```sh
# Data Hub 테스트 볼륨 초기화
docker compose run --rm --no-deps --entrypoint python datahub \
  scripts/manage_hub_storage.py initialize --db /var/lib/poudy-datahub/poudy-data-hub.sqlite3
```

### Data Hub 백업 타이머

Data Hub 호스트의 백업 타이머는 `datahub/systemd`에서 관리합니다.

| 타이머 | 일정 | 하는 일 |
| --- | --- | --- |
| `poudy-datahub-backup-daily` | 매일 03:15 KST | SQLite를 떠서 S3에 올리고 내려받아 검증 |
| `poudy-datahub-backup-weekly` | 일요일 03:45 KST | S3 백업으로 복원 검증 |
| `poudy-datahub-backup-maintenance` | 6시간마다 | 로컬 백업 압축과 보관 기간 정리 |
| `poudy-datahub-backup-audit` | 6시간마다 | 백업 용량 점검(읽기 전용) |

타이머는 떠 있는 Data Hub 컨테이너에 `docker compose exec`로 들어가 실행합니다. 사용 중인 백업 파일을 건너뛰는 검사가 `/proc`을 읽기 때문에, API와 같은 컨테이너에서 돌아야 API가 열어 둔 파일을 알아봅니다. 보관 정리는 처음 한 번 `initialize`로 상태 파일을 만들어야 시작합니다. 원격 백업 삭제는 따로 켜기 전까지 하지 않습니다.

```sh
cd /opt/poudy/repo/deploy/compose/datahub
docker compose exec -T datahub python scripts/maintain_hub_backups.py initialize \
  --db /var/lib/poudy-datahub/poudy-data-hub.sqlite3
sudo install -m 0644 systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now poudy-datahub-backup-daily.timer poudy-datahub-backup-weekly.timer \
  poudy-datahub-backup-maintenance.timer poudy-datahub-backup-audit.timer
```

## GitHub Actions 배포

`.github/workflows/deploy.yml`이 `dev`는 스테이징, `main`은 운영으로 배포합니다.

1. 백엔드 이미지를 ARM 러너에서 빌드해 ECR `poudy-backend`에 커밋 앞 8자리 태그로 올립니다. 같은 태그가 이미 있으면 빌드를 건너뜁니다.
2. SSM Run Command로 백엔드 호스트에서 `deploy/compose/deploy.sh`를 실행합니다.
3. 백엔드가 정상으로 뜬 뒤 프론트 이미지를 빌드합니다. Next.js prerender가 그 환경의 공개 API를 부르기 때문입니다. ECR 태그는 덮어쓸 수 없어서 프론트 태그에는 실행 번호를 붙입니다.
4. 같은 방식으로 프론트 호스트에 배포합니다.

`deploy.sh`는 호스트의 `.env`에서 이미지 태그만 바꾸고 `docker compose up --wait`로 healthcheck를 기다린 뒤, 역할 디렉터리의 `validate.sh`로 배포 뒤 검사를 합니다. 둘 중 하나라도 실패하면 직전 `.env`로 되돌려 다시 띄우고 실패로 끝나므로 다음 단계는 돌지 않습니다. 되돌린 버전도 다시 검사해 결과를 로그에 남기고, 되돌린 버전마저 healthy로 뜨지 않으면 `ROLLBACK FAILED`를 남깁니다. 백엔드는 배포할 때마다 Parameter Store `/poudy/<환경>/backend/env`에서 `.env.backend`를 새로 받습니다. 호스트는 배포 전에 해당 커밋의 `deploy/compose`, `deploy/monitoring`을 `/opt/poudy/repo`에 받아 둡니다.

### 배포 뒤 검사

compose healthcheck는 백엔드 actuator, 프론트 3000 포트, Nginx `/nginx-health`만 봅니다. `validate.sh`는 실제 DB와 호스트에서만 드러나고 롤백으로 고쳐지는 실패만 봅니다.

- 백엔드(`backend/validate.sh`): 백엔드 주소의 `/api/categories`, 제품 검색, 제품·성분 자동완성이 빈 목록이 아닌지 봅니다. 카탈로그 데이터, `search.sql`의 검색 뷰·함수, 검색 타임아웃 문제가 여기서 드러납니다.
- 프론트(`frontend/validate.sh`): 그 호스트의 Nginx를 거친 `/`, `/api/categories`, 내부 API listener의 `/api/categories`, API에서 고른 제품 하나의 상세 페이지를 봅니다. TLS를 켠 호스트는 `--resolve`로 붙어 인증서도 검증합니다.

저장소 파일로 정해지는 설정은 CI에서 머지 전에 확인합니다. 별칭 도메인 301, ACME 경로, HTTP/2, 내부 listener 바인딩, SSR API 주소는 `deploy/tests/nginx-frontend-routing.test.py`, sitemap 캐시는 `nginx-api-cache.test.py`, 스테이징 sitemap 404와 이미지 최적화 꺼짐은 클라이언트 테스트가 봅니다. 인증서 만료는 배포와 무관하게 생기므로 Grafana `Poudy TLS Certificate Expiring` 경보가 맡습니다.

### 수동 롤백

자동 롤백은 바로 직전 배포 하나로만 돌아갑니다. 그보다 앞 버전이 필요하거나 배포 뒤에 문제를 찾았을 때는 다음 중 하나를 씁니다.

- GitHub Actions에서 돌아가려는 커밋의 성공한 `Deploy` 실행을 "Re-run all jobs" 합니다. 백엔드는 ECR에 남은 그 태그를 그대로 배포하고, 프론트는 그 커밋으로 다시 빌드합니다. `workflow_dispatch`는 브랜치 최신 커밋을 배포하므로 롤백에 쓰지 않습니다.
- 호스트에서 SSM으로 `bash /opt/poudy/repo/deploy/compose/deploy.sh <역할> <환경> <ECR 태그>`를 실행합니다. 백엔드 태그는 커밋 앞 8자리, 프론트 태그는 `865c19bb-50769223337-1`처럼 ECR에 있는 전체 태그입니다.

ECR은 저장소마다 태그 이미지 20개를 남깁니다. Flyway 마이그레이션은 되돌리지 않으므로, 스키마를 바꾸는 배포는 이전 버전 코드가 새 스키마에서도 돌아가야 롤백할 수 있습니다.

AWS 접근은 액세스 키 없이 GitHub OIDC로 합니다. 새 계정의 `poudy-github-deploy-staging`과 `poudy-github-deploy-production` 역할은 각각 이 저장소의 `dev`, `main` 브랜치에서 실행된 워크플로만 맡을 수 있습니다. 권한은 해당 환경의 ECR 저장소에 이미지 올리기와, `Env`·`Role` 태그가 맞는 프론트·백엔드 호스트에 `AWS-RunShellScript` 실행으로 제한합니다. 호스트 이름은 `poudy-<환경>-<역할>`이고 `Env`, `Role` 태그가 있어야 대상으로 잡힙니다.

## 호스트 관측 연결

모니터링 서버에서 Grafana용 Cloudflare Tunnel을 연결할 때는 `.env.tunnel`에 `TUNNEL_TOKEN`을 넣고 실행합니다.

```sh
docker compose --profile tunnel up -d
```

Tunnel은 `monitoring.poudy.site`를 Grafana `http://grafana:3000`에 연결합니다. 각 호스트의 Alloy는 이 터널을 쓰지 않고 VPC 사설망으로 Prometheus, Loki, Tempo에 바로 보냅니다.

프론트·백엔드·DB 호스트에서 Alloy를 함께 띄우려면 역할 디렉터리의 `.env`에 `POUDY_ALLOY_CONFIG`로 기존 환경별 Alloy 설정 파일을 지정합니다. 예를 들어 운영 백엔드는 `../../monitoring/alloy/production-backend.alloy`를 씁니다. `.env.alloy`에는 새 수집 대상의 `POUDY_METRICS_WRITE_URL`과 설정에 해당하는 `POUDY_LOGS_WRITE_URL`, `POUDY_TRACES_WRITE_URL`을 넣습니다. DB는 기존 모니터링 사용자 DSN인 `PG_EXPORTER_DSN`도 지정합니다.

```sh
# 프론트·백엔드·DB 각 역할 디렉터리에서
docker compose -f compose.yaml -f ../monitoring/alloy.compose.yaml up -d alloy
```

Alloy는 기존 지표와 로그 필터를 재사용하고 백엔드 로그를 Docker의 journald 태그로 읽습니다. 프론트 nginx와 PostgreSQL 로그는 호스트의 `/var/log/nginx`, `/var/log/postgresql`에 파일로 남겨 기존 Alloy 설정이 그대로 읽게 합니다. PostgreSQL은 요일별 파일(`postgresql-%a.log`)을 쓰고 일주일 뒤 같은 파일을 비워 다시 씁니다. nginx 로그는 프론트 호스트에 `frontend/logrotate-nginx`를 `/etc/logrotate.d/poudy-nginx`로 설치해 돌립니다. 수집 설정을 바꾸면 [Alloy를 다시 만들고 수집 상태를 확인합니다](../monitoring/README.md#수집-설정-변경과-확인).

Grafana 알림은 `deploy/monitoring/grafana/provisioning/alerting`에서 읽습니다. 이전 Grafana에서 화면으로 만든 서비스 경보는 `poudy-service-alerts.json`으로 옮겼습니다. 프론트 공개 경로, 백엔드 Actuator·프로세스, 서버 CPU·메모리·디스크·지표 끊김 경보입니다. CPU·메모리·디스크 경보는 운영 프론트·백엔드(`environment="prod"`)와 운영 DB(`environment="shared"`)를 봅니다. 백엔드 장애는 `Backend Process Missing`과 `Backend Actuator Health Down`이 알립니다. 연락처 `Discord Production`은 `poudy-contact-points.yaml`이 만들고, 주소는 Parameter Store `/poudy/monitoring/discord-production-webhook`에서 받은 `.env.discord-webhook`으로 넘깁니다. 이 파일이 없으면 Grafana가 프로비저닝에 실패해 시작하지 않습니다. 프론트 경보는 공개 경로 프로브 결과를 쓰므로 `POUDY_PROBE_PUBLIC_ENDPOINTS=true`가 아니면 실패로 판정합니다.
