# MVP 인프라 로그·모니터링

## 현재 구성

2026-12-21에 새 AWS 계정(`372293372179`)으로 옮겼습니다(#1342). 모니터링 서버와 수집 대상은 모두
같은 VPC의 EC2이고, 각 호스트는 역할별 Docker Compose로 실행합니다. 실행 절차는
[EC2용 Docker Compose 배포](../compose/README.md)에 있습니다.

- 모니터링 서버: Prometheus, Loki, Tempo, Grafana, Blackbox Exporter, node-exporter, cloudflared를
  `deploy/compose/monitoring`으로 실행합니다.
- 수집: 프론트·백엔드·DB 호스트마다 Alloy 컨테이너가 지표, 로그, 트레이스를 VPC 사설망으로 모니터링
  서버에 보냅니다. 받는 주소는 각 호스트의 `.env.alloy`(`POUDY_METRICS_WRITE_URL` 등)에 둡니다.
- 화면: `monitoring.poudy.site`는 Cloudflare Tunnel로 Grafana에 연결합니다. 모니터링 서버는 밖에서
  들어오는 포트를 열지 않습니다.
- 알림: Grafana 경보는 Discord 운영 채널로 보냅니다. 배포 결과는 GitHub Actions가 Discord Worker로
  보냅니다.
- 모니터링 서버 감시: 모니터링 서버가 죽으면 Grafana 경보도 함께 멈춥니다. 그래서 AWS 밖의
  Discord Worker가 5분마다 `monitoring.poudy.site/api/health`를 확인하고, 10분 넘게 응답이 없으면
  Discord 운영 채널에 알립니다([Discord Worker](../../infra/discord-worker/README.md#모니터링-서버-감시)).
- 보존 기간: Prometheus 15일, Loki 7일(168h, 모니터링 서버 로컬 디스크), Tempo 24시간.

## 결정

APM과 별도 로그 SaaS는 도입하지 않습니다.

- 로컬 장애 분석: 각 호스트의 journald를 유지합니다. 백엔드 컨테이너 로그는 journald의
  `poudy-backend` 태그로 남습니다.
- 중앙 로그: Alloy가 백엔드 journal과 Nginx, PostgreSQL 로그 파일을 필터링해 Loki로 보냅니다.
  각 로그의 첫 줄만 보내고, 검색어 원문을 담는 검색 이벤트는 보내지 않습니다.
- 자원 지표: Alloy의 unix·process exporter로 CPU, 메모리, 디스크, 프로세스 수를 60초 간격으로 수집합니다.
- 외부 경로: Blackbox Exporter가 Production·Staging의 공개 프론트 페이지와 API를 1분마다 확인합니다.

Spring Boot 로그는 수집 파이프라인에서 ISO 날짜로 시작하지 않는 줄(예외 클래스·메시지, `Caused by:`,
스택 프레임, 여러 줄 메시지의 이어진 줄, 시작 배너)과 `searchType=` 키가 있는 검색 이벤트(상품 검색,
공유 텍스트)를 제외합니다. 운영과 staging은 같은 규칙을 씁니다(#890). PostHog는 사용자 행동 분석
범위이므로 이 구성에 포함하지 않습니다.

## 로그 위치와 보존

| 대상 | 위치 | 보존 |
| --- | --- | --- |
| Nginx access/error | 프론트 호스트 `/var/log/nginx/` | `frontend/logrotate-nginx` 회전, Loki 7일 |
| Next.js | 프론트 호스트 `docker compose logs frontend` | 중앙 수집하지 않음 |
| Spring Boot | 백엔드 호스트 `journalctl -t poudy-backend` | journald, Loki 7일 |
| PostgreSQL | DB 호스트 `/var/log/postgresql/postgresql-%a.log` | 요일별 파일 7일, Loki 7일 |
| 커널·systemd·sshd | 각 호스트 journal | journald, Loki 7일 |
| 배포 | GitHub Actions 실행 기록 | GitHub 기본 보존 |

## 저장소 파일

- `journald-poudy.conf`: 로컬 journal의 영속 저장·상한
- `grafana/dashboards/poudy-backend-production.json`: 운영 메트릭·상태·로그·JVM 대시보드의 파일 프로비저닝용 클래식 JSON
- `grafana/dashboards/poudy-backend-staging.json`: 스테이징 전용 메트릭·상태·로그 대시보드
- `grafana/dashboards/poudy-backend-logs.json`: 파일 프로비저닝용 클래식 JSON 형식의 Loki 로그 전용 대시보드
- `grafana/provisioning/dashboards/poudy.yaml`: 파일 기반 대시보드 프로비저닝 설정
- `alloy/staging.alloy`: 스테이징 EC2의 systemd/프로세스/Actuator 메트릭, `/actuator/health` HTTP probe, 백엔드 journal을 수집하는 Alloy 설정
- `alloy/production-backend.alloy`: 운영 백엔드 EC2의 같은 수집 설정
- `alloy/production-frontend.alloy`: 운영 프론트 EC2 자원·Nginx/Next.js 프로세스와 systemd 지표를 Prometheus로 보내는 설정
- `alloy/staging-frontend.alloy`: staging 프론트 EC2에 둘 같은 구성의 설정. `environment="staging"`, `service="poudy-frontend"`를 붙인다
- `alloy/database.alloy`: 운영 DB EC2의 호스트·PostgreSQL 지표. `environment="shared"`, `service="poudy-database"`. exporter는 `postgres` DB로 접속하고 `poudy_prod`만 수집한다
- `alloy/staging-database.alloy`: staging DB EC2의 같은 수집 설정. `environment="staging"`, `service="poudy-database"`. `grafana/dashboards/poudy-database.json`은 `DB host` 변수로 두 호스트를 고르고, `poudy-backend-staging.json`의 호스트 패널은 `service!~"poudy-frontend|poudy-database"`로 DB 호스트를 뺀다
- `blackbox/blackbox.yml`, `prometheus/prometheus.yml`: 공개 페이지/API 가용성 프로브 구성. [모니터링 Compose](../compose/monitoring/compose.yaml)에서 Tempo도 실행한다
- `tempo/tempo.yaml`: 모니터링 서버의 단일 Tempo 설정(OTLP HTTP 수신, 로컬 저장, 보존 24h)
- `grafana/provisioning/datasources/datasources.yml`: Grafana 데이터 소스 프로비저닝 원본(Prometheus, Loki, Tempo). 2026-11-11 서버 파일을 옮겨 왔고 Loki → Tempo 파생 필드와 Tempo의 span → Loki 이동 설정을 더했다
- `grafana/dashboards/poudy-frontend-availability.json`: Production·Staging 공개 페이지/API 상태 및 응답시간 대시보드
- `grafana/dashboards/poudy-frontend-production-resources.json`: 운영 프론트 EC2 자원·프로세스 대시보드
- `grafana/dashboards/poudy-frontend-staging-resources.json`: staging 프론트 EC2 자원·프로세스 대시보드

[이전 계정의 적용 기록과 장애 분석](https://github.com/woowacourse-teams/2026-poudy/blob/268ed588e1706c7a9f0f99024a02f8c984b30f86/deploy/monitoring/README.md#이전-계정-적용-기록)은 이전 리비전에서 볼 수 있습니다.

## 수집 설정 변경과 확인

프론트·백엔드·DB 호스트에서 해당 역할의 Compose 디렉터리로 이동합니다.
`.env`의 `POUDY_ALLOY_CONFIG`가 환경과 역할에 맞는 파일을 가리키는지 확인합니다.
Alloy는 설정을 시작할 때 읽습니다. 설정 파일과 시작 스크립트를 함께 갱신한 뒤 컨테이너를 다시 만듭니다.

```bash
docker compose -f compose.yaml -f ../monitoring/alloy.compose.yaml up -d --force-recreate alloy
docker compose -f compose.yaml -f ../monitoring/alloy.compose.yaml logs --tail=50 alloy
```

- 백엔드 로그는 Docker의 journald 태그 `poudy-backend`로 읽습니다. 호스트의 서비스 이벤트는
  Docker와 DB 백업 서비스만 수집합니다. 앱 상태는 프로세스 지표와 Actuator로 확인합니다.
- Grafana에서 환경별 지표와 로그의 최근 수집 시각을 확인합니다. 스테이징 백엔드는
  `127.0.0.1:4318`로 보낸 트레이스가 Tempo에도 나타나는지 확인합니다.
- 부하 시험 호스트에는 스테이징의 트레이스 전송 설정을 복사하지 않습니다.
  대량의 트레이스가 모니터링 서버의 디스크를 채우면 지표와 로그 수집도 중단될 수 있습니다.

## 공개 경로 Probe 운영 기준

외부 HTTPS 체크는 위의 Blackbox Exporter와 Prometheus 설정으로 관리합니다. 대상을
추가하거나 변경할 때 `prometheus/prometheus.yml`의 `poudy_public_endpoints` job과
프론트 availability 대시보드를 함께 수정합니다. 공개 프론트 페이지는 Nginx와 Next.js까지,
공개 API URL은 DNS·Cloudflare·Nginx의 백엔드 프록시 경로까지 검사합니다. 이 방식은
브라우저 렌더링이나 사용자별 응답을 확인하지 않으며, 내부 서비스 상태는 각 환경의
Actuator health probe로 별도 감시합니다.

## 보안 정책

- Nginx access log는 method·path·status·latency·upstream status만 남기며 query string,
  Referer, Cookie, Authorization header를 기록하지 않습니다.
- Nginx error log는 `warn` 이상만 남깁니다. 운영 장애 분석에 필요한 경우에도 원문에
  토큰이 포함된 요청 URL을 넣지 않도록 애플리케이션에서 secret을 예외 메시지로 만들지
  않습니다.
- Next.js 로그는 중앙 수집하지 않습니다. Spring Boot 로그는 Loki로 보내기 전에
  `PRODUCT_SEARCH` 이벤트 및 예외·스택 프레임을 필터링합니다. 이 필터는 Alloy 단계의
  보호 장치이며 애플리케이션 코드의 로그 정책 검토를 대체하지 않습니다.
- staging 트레이스는 URL 쿼리, SQL 바인딩 값, 예외 메시지를 앱과 Alloy 두 단계에서 제거합니다
  ([스테이징 Alloy 설정](alloy/staging.alloy)).

## 운영 확인 명령

```bash
# 프론트 호스트
cd /opt/poudy/repo/deploy/compose/frontend && sudo docker compose ps
sudo tail -n 100 /var/log/nginx/error.log
# 백엔드 호스트
cd /opt/poudy/repo/deploy/compose/backend && sudo docker compose ps
sudo journalctl -t poudy-backend -n 100 --no-pager
# 공통
df -h /
free -m
```
