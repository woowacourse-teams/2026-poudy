# 배포 실행 구성

서비스는 AWS 계정 `372293372179`의 EC2에서 역할별 Docker Compose로 실행합니다(#1342).
호스트 준비와 역할별 실행 절차는 [EC2용 Docker Compose 배포](compose/README.md)에 있습니다.

## 배포 실행 방식

`.github/workflows/deploy.yml`이 `dev`는 스테이징, `main`은 운영으로 배포합니다.
GitHub Actions가 이미지를 빌드해 ECR에 올리고, Systems Manager Run Command로 각 호스트의
`deploy/compose/deploy.sh`를 실행합니다. 새 컨테이너가 정상으로 뜨지 않으면 호스트에서 이전 태그로
되돌립니다. 배포 결과는 Discord Worker가 채널에 한 줄로 알립니다.

- 프론트 호스트: Nginx 컨테이너 `:80`·`:443` → Next.js 컨테이너 `:3000`
- HTTP `:80` → HTTPS `:443` 리다이렉트
- 공개 브라우저 API: Nginx `:443/api/*` → 백엔드 호스트 사설 IP `:8080`
- Next.js 서버 API: Nginx `127.0.0.1:8081/api/*` → 같은 백엔드 upstream
- 백엔드 호스트: Spring Boot 컨테이너 `:8080`. 설정은 Parameter Store `/poudy/<환경>/backend/env`에서
  배포 때마다 받습니다.
- 로그인 세션: 백엔드가 정상 종료할 때 `sessions` 볼륨에 저장하고 다시 뜰 때 불러옵니다.
- 데이터: DB 호스트의 PostgreSQL 컨테이너. 이미지와 피드백 첨부는 S3 `poudy-storage`에 저장합니다.
- 인증서: 프론트 호스트의 certbot 컨테이너가 `letsencrypt` 볼륨에 발급·갱신합니다.

ALB는 쓰지 않습니다. 프론트 호스트의 Nginx가 외부 진입점이고, 백엔드 요청은 백엔드 호스트의
사설 IP로 보냅니다.

### 스테이징과 PR preview

staging 프론트도 운영과 같은 구조입니다(#654). 세션 쿠키를 운영과 같은 조건에서 확인하려면
화면과 API가 같은 출처여야 해서 Vercel staging(`poudy-staging.vercel.app`)을 걷어 냈습니다.
- `staging.poudy.site` → staging 프론트 Nginx → `/`는 Next.js, `/api/*`는 staging 백엔드
  사설 IP `:8080`
- 도메인은 `deploy/config/frontend-site-staging.env`로 정합니다. 별칭(`www`)은 없습니다.
- PR preview는 Vercel에 두고 `pr-<PR 번호>.preview.poudy.site`로 엽니다. `client-ci.yaml`이
  배포 뒤 별칭을 붙이고 PR이 닫히면 `client-preview-cleanup.yaml`이 뗍니다. `*.vercel.app`은
  API와 다른 사이트라 세션 쿠키가 실리지 않습니다. 와일드카드 인증서는 Cloudflare의
  `_acme-challenge.preview` NS 레코드를 `ns1.vercel-dns.com`·`ns2.vercel-dns.com`으로 위임해
  Vercel이 발급·갱신합니다. 이 레코드를 지우면 갱신이 멈춥니다.
- staging 백엔드는 `prod,staging` 프로필로 뜨고, `application-staging.yml`이 CORS 허용 출처를 PR preview
  `https://*.preview.poudy.site`로 정합니다. staging 화면은 같은 출처라 CORS가 필요 없고, 서버의
  `CLIENT_DOMAIN`은 쓰지 않습니다.

### 디자인 시스템 Storybook

디자인 시스템 Storybook은 프론트 호스트의 Nginx가 정적 파일로 내보냅니다(#859).

| 환경 | 도메인 |
| --- | --- |
| production | `ds.poudy.site` |
| staging | `ds.staging.poudy.site` |

- 도메인은 `deploy/config/frontend-site-<환경>.env`의 `POUDY_STORYBOOK_HOST`로 정합니다. 값을 비우면 Storybook을 열지 않습니다.
- 프론트 이미지를 빌드할 때 `package-storybook.sh`로 정적 파일을 만들어 Nginx 이미지의 `/var/www/poudy-storybook`에 넣습니다.
- 인증서가 Storybook 도메인을 포함할 때만 Nginx의 Storybook 구간을 켭니다. 포함하지 않으면 앱만 열고 Storybook은 건너뜁니다.
- 모든 응답에 `X-Robots-Tag: noindex, nofollow`를 붙이고, `/robots.txt`는 모든 경로를 막습니다.
- 이름에 content hash가 있는 `assets/`는 1년 동안 캐시하고, 나머지 파일은 배포마다 새로 받게 합니다.

### Nginx 캐시 정책

`ec2-nginx.conf`는 Nginx 디스크 캐시 영역을 만들고, 프론트 설정은 다음 세 종류만
캐시합니다.

- `/_next/static/` 및 확장자가 명확한 정적 자산: 브라우저와 Nginx 캐시를 사용합니다.
  Next.js content hash 자산은 1일, 공개 파일은 1시간의 Nginx TTL을 사용합니다.
- 정확히 `GET /api/categories`: 200 응답만 30초 동안 캐시합니다. 쿼리 문자열과
  `Origin`을 캐시 키에 포함하고, `Authorization` 또는 Cookie가 있는 요청은 캐시를
  우회합니다. `X-Poudy-Cache: HIT|MISS|BYPASS`로 실제 경로를 확인할 수 있습니다.
- `/sitemap-pages.xml`, `/sitemap-products.xml`, `/sitemap-ingredients.xml`: 완성된 200 XML만
  `poudy_sitemaps` 파일 캐시에 저장합니다. 제품은 12시간, 페이지·성분은 24시간
  유지하며 만료 갱신이나 일시적인 Next.js 5xx에는 기존 정상 XML을 제공합니다.
  캐시는 Nginx 컨테이너에만 남으므로 컨테이너를 교체하면 비워집니다.
  cache key는 query와 요청 헤더를 제외한 `sitemap:$uri`이고, Cookie·Authorization·
  RSC 관련 헤더는 upstream에 전달하지 않습니다.

feedback·product request를 포함한 변경 요청과 나머지 API는 캐시 대상이 아닙니다. S3
데이터가 갱신되면 최대 30초 동안 categories 응답이 이전 값일 수 있으므로, 더 짧은
최신성이 필요하면 TTL을 조정하거나 해당 경로를 캐시에서 제외합니다.

### Nginx 요청 제한 정책

공개 server block은 IP별로 모든 `/api/*`를 `30r/s`, `burst=120`으로 제한합니다.
자동완성과 제품 개수 API는 이 일반 제한만 적용합니다. 사용자 입력 과정에서 호출량이 많고
여러 사용자가 공인 IP를 공유할 수 있으므로 별도 낮은 한도를 중복 적용하지 않습니다. 공유
매칭 API만 추가로 `10r/s`, `burst=30` 제한을 받습니다. 두 제한 모두 `nodelay`이며 burst를
넘으면 429를 반환합니다. Spring MVC가 같은 공유 매칭 API로 처리하는 세미콜론 path
parameter도 추가 제한에 포함됩니다.
HTML/RSC 페이지와 sitemap에는 별도 요청 제한을 적용하지 않습니다.

access log는 query string이 없는 `$uri`, listener port와 `$limit_req_status`를 기록합니다.

Nginx 템플릿은 이미지에 포함됩니다. 프론트 배포가 끝나면 운영 프론트 호스트에서 확인합니다.

```bash
cd /opt/poudy/repo/deploy/compose/frontend
sudo docker compose exec -T nginx nginx -t
curl --fail --silent --show-error -D - \
  https://poudy.site/api/categories -o /dev/null
curl --fail --silent --show-error -D - \
  https://poudy.site/api/categories -o /dev/null
```

두 번째 요청에 `X-Poudy-Cache: HIT`가 나타나는지 확인합니다. 설정을 되돌릴 때는
Nginx 템플릿을 이전 버전으로 복원하고 프론트를 다시 배포합니다.

HTTPS 활성화 후 로컬 검증:

```bash
curl -I http://poudy.site
curl -I --resolve www.poudy.site:80:127.0.0.1 \
  'http://www.poudy.site/products/601?source=canonical-probe'
curl -I --resolve www.poudy.site:443:127.0.0.1 \
  'https://www.poudy.site/products/601?source=canonical-probe'
curl -k --resolve poudy.site:443:127.0.0.1 https://poudy.site/nginx-health
curl -k --resolve poudy.site:443:127.0.0.1 https://poudy.site/api/categories
curl http://127.0.0.1:8081/api/categories
ss -ltnp '( sport = :8081 )'
curl -k --resolve poudy.site:443:127.0.0.1 \
  -D - -o /dev/null https://poudy.site/sitemap-pages.xml
curl -k --resolve poudy.site:443:127.0.0.1 \
  -H 'Cookie: poudy_sitemap_probe=1' \
  -H 'Authorization: Bearer deployment-probe' \
  -H 'RSC: 1' \
  -D - -o /dev/null 'https://poudy.site/sitemap-pages.xml?probe=1'
```

두 `www` 요청은 모두 `301`과
`Location: https://poudy.site/products/601?source=canonical-probe`를 반환해야 합니다.
DNS를 우회하지 않은 외부 환경에서도 인증서와 최종 응답을 함께 확인합니다.

```bash
curl --fail --silent --show-error --location --head \
  'https://www.poudy.site/products/601?source=canonical-probe'
```

첫 응답은 위 대표 URL을 가리키는 `301`, 마지막 응답은 `poudy.site`의 정상 응답이어야
합니다. 인증서 검증을 생략하는 옵션은 사용하지 않습니다.

`ss`는 `127.0.0.1:8081`만 보여야 하며 `0.0.0.0:8081`, `[::]:8081` 또는 프론트
사설 IP의 8081이 나타나면 배포하지 않습니다.
첫 sitemap 요청이 `MISS`였다면 두 번째 요청은 `X-Poudy-Cache: HIT`여야 하며,
`Set-Cookie`와 RSC 관련 `Vary`가 응답에 없어야 합니다. cold sitemap 생성 시간이
60초에 근접하면 실제 p99와 검증한 최악 시간에 여유를 더해 `proxy_read_timeout`,
`proxy_cache_lock_age`, `proxy_cache_lock_timeout`을 함께 조정합니다.

백엔드가 세미콜론 경로를 같은 API로 처리하는지 로컬 listener에서 비교합니다.

```bash
curl --fail --silent --show-error \
  'http://127.0.0.1:8081/api/products/share-matches?text=%ED%85%8C%EC%8A%A4%ED%8A%B8' \
  --output /tmp/poudy-share-match-canonical.json
curl --fail --silent --show-error \
  'http://127.0.0.1:8081/api/products;probe=1/share-matches;probe=1?text=%ED%85%8C%EC%8A%A4%ED%8A%B8' \
  --output /tmp/poudy-share-match-semicolon.json
sha256sum /tmp/poudy-share-match-canonical.json /tmp/poudy-share-match-semicolon.json
```

두 hash가 같아야 합니다. 공개 추가 제한은 낮은 트래픽 시간에 프론트 호스트 loopback으로
제한된 burst만 보내 확인합니다.

```bash
seq 1 60 | xargs -P 60 -I % curl --insecure --resolve poudy.site:443:127.0.0.1 \
  --silent --output /dev/null --write-out '%{http_code}\n' \
  'https://poudy.site/api/products;probe=1/share-matches;probe=1?text=%ED%85%8C%EC%8A%A4%ED%8A%B8' \
  | sort | uniq -c

sleep 10

seq 1 160 | xargs -P 160 -I % curl --insecure --resolve poudy.site:443:127.0.0.1 \
  --silent --output /dev/null --write-out '%{http_code}\n' \
  'https://poudy.site/api/brands' \
  | sort | uniq -c
```

각 실행에서 정상 응답과 429가 함께 나타나야 합니다. 이어서 access log에서
`listener=443`, `limit_req=REJECTED`와 query string이 기록되지 않은 것을 확인합니다.

## 보안 실행 기준

- 백엔드 컨테이너는 root가 아닌 사용자(`10001`)로 실행합니다.
- AWS 자격 증명과 환경별 비밀 값은 저장소와 이미지에 넣지 않습니다. 호스트는 EC2 역할로
  Parameter Store와 ECR에 접근합니다.
- 백엔드 `:8080`은 보안 그룹에서 같은 환경의 프론트 호스트와 Data Hub 호스트만 받습니다.

로그 수집과 대시보드는 [`deploy/monitoring/README.md`](monitoring/README.md)에 정리합니다.

## 피드백 보유 기간 관리

운영 프로필은 매일 03:30(Asia/Seoul)에 PostgreSQL `created_at`이 83일 지난 피드백과
제품 정정 요청을 최대 500건씩 고릅니다. 각 항목은 첨부 이미지(`poudy/feedback/images/{imageId}`)를 먼저 삭제하고
DB 행을 마지막에 삭제합니다. S3 삭제가
실패하면 DB 행을 남겨 다음 날 재시도하므로 이미지 키를 잃지 않습니다. 이 7일 여유로 일시적인
실패가 있어도 개인정보 처리방침의 90일 한도 전에 복구할 수 있습니다.

운영자는 최소 주 1회 다음을 확인합니다.

1. 백엔드 호스트의 `journalctl -t poudy-backend`에서 `만료 의견 보유기간 정리`의 실패 수가 0인지 확인합니다.
2. DB에서 `created_at <= now() - interval '83 days'`인 `feedback`과
   `product_correction_request` 행이 남지 않았는지 확인합니다.
3. 실패가 있으면 S3 delete 권한과 네트워크를 복구하고 서비스를 재시작하거나 다음 예약 실행을
   기다린 뒤, DB 행과 해당 이미지 객체가 함께 없어졌는지 재확인합니다.
4. 점검 시각, cutoff, 선택·삭제·실패 건수와 조치 결과를 운영 기록에 남깁니다. 로그에는 의견
   ID나 내용이 출력되지 않습니다.

임시 이미지는 `pending_image` 행을 기준으로 정리 작업이 24시간 만료와 유예 시간이 지난 것을 별도 정리합니다. 버킷
버전 관리가 비활성화되어 있으므로 일반 삭제는 복구할 수 없습니다.

## PostgreSQL 배포 전 확인

Parameter Store `/poudy/<환경>/backend/env`에 해당 환경의 `POUDY_DB_URL`, `POUDY_DB_USERNAME`,
`POUDY_DB_PASSWORD`를 설정합니다. DB에 스키마·검색 객체·카탈로그가 준비되지 않았다면 새 백엔드
컨테이너가 정상으로 뜨지 않고 `deploy.sh`가 이전 태그로 되돌립니다. 실패 원인은 GitHub Actions
배포 로그에 함께 남는 컨테이너 로그에서 확인합니다.
