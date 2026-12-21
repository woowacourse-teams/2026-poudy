# Poudy 전체 서비스·배포 구조

운영과 스테이징은 각각 프론트, 백엔드, DB를 별도 EC2에서 Docker Compose로 실행합니다.
[계정 이전 기록](https://github.com/woowacourse-teams/2026-poudy/issues/1342)과
[역할별 실행 절차](../../deploy/compose/README.md)를 함께 참고하세요.

## 전체 요청 흐름

```mermaid
flowchart LR
    user[웹 사용자]
    mobile[모바일 앱 WebView]
    dns[공개 DNS]

    subgraph prod[Production]
        subgraph prodfe[Frontend EC2]
            prodnginx[Nginx :80/:443]
            prodnext[Next.js 컨테이너<br/>127.0.0.1:3000]
            prodlocal[내부 Nginx listener<br/>127.0.0.1:8081]
        end
        prodbe[Backend EC2<br/>Spring Boot 컨테이너 :8080]
    end

    subgraph staging[Staging]
        subgraph stagefe[Frontend EC2]
            stagenginx[Nginx :80/:443]
            stagenext[Next.js 컨테이너<br/>127.0.0.1:3000]
            stagelocal[내부 Nginx listener<br/>127.0.0.1:8081]
        end
        stageapp[Backend EC2<br/>Spring Boot 컨테이너 :8080]
    end
    vercel[Vercel PR preview<br/>pr-번호.preview.poudy.site]

    subgraph proddbhost[Production DB EC2 / PostgreSQL :5432]
        proddb[(poudy_prod)]
    end

    subgraph stagedbhost[Staging DB EC2 / PostgreSQL :5432]
        stagedb[(poudy_staging)]
    end

    subgraph monitoring[Monitoring EC2]
        blackbox[Blackbox Exporter]
        prometheus[Prometheus]
        grafana[Grafana]
        loki[Loki]
        tunnel[Cloudflare Tunnel]
    end
    alloy[프론트·백엔드·DB 호스트의 Alloy]

    user -->|https://poudy.site| dns --> prodnginx
    mobile -->|서비스 WebView URL| dns
    user -->|monitoring.poudy.site| tunnel --> grafana
    prodnginx -->|페이지·RSC·정적 자산| prodnext
    prodnginx -->|브라우저 /api/*| prodbe
    prodnext -->|서버 요청| prodlocal
    prodlocal -->|Backend 사설 IP :8080| prodbe
    prodbe -->|사설망| proddb

    user -->|https://staging.poudy.site| dns --> stagenginx
    stagenginx -->|페이지·RSC·정적 자산| stagenext
    stagenginx -->|브라우저 /api/*| stageapp
    stagenext -->|서버 요청| stagelocal
    stagelocal -->|Backend 사설 IP :8080| stageapp
    stageapp -->|사설망| stagedb
    user -->|PR preview| vercel
    vercel -->|STAGING_API_BASE_URL<br/>https://staging.poudy.site/api/*| stagenginx

    prodbe -->|피드백 이미지 객체| s3[(S3 poudy-storage<br/>비공개 피드백 이미지)]
    stageapp -->|스테이징 prefix| s3
    blackbox -->|HTTPS probe| prodnginx
    blackbox -->|HTTPS probe| stagenginx
    prodnginx -->|로컬 지표 수집| alloy
    prodbe -->|로컬 지표·Actuator·로그 수집| alloy
    stagenginx -->|로컬 지표 수집| alloy
    stageapp -->|로컬 지표·Actuator·로그 수집| alloy
    proddb --> alloy
    stagedb --> alloy
    alloy -->|사설망 지표| prometheus
    alloy -->|사설망 로그| loki
    alloy -->|스테이징 트레이스| tempo[Tempo]
    tempo --> grafana
    prometheus --> grafana
    loki --> grafana
```

### 웹 요청

운영은 `poudy.site`, 스테이징은 `staging.poudy.site`에서 요청을 받습니다.
`www.poudy.site`는 경로와 쿼리 문자열을 유지한 채 `poudy.site`로 리다이렉트합니다.

- 프론트 호스트의 Nginx가 TLS를 처리합니다. 브라우저의 `/api/*` 요청은 해당 환경의
  `POUDY_BACKEND_UPSTREAM`으로, 페이지와 RSC 요청은 로컬 Next.js로 보냅니다.
- Next.js 서버 컴포넌트와 사이트맵은 로컬 Nginx의 `127.0.0.1:8081`을 통해 백엔드에 요청합니다.
  백엔드의 Actuator는 별도 호스트에서 같은 포트를 사용합니다.
- PR 미리보기는 Vercel에서 `pr-<PR 번호>.preview.poudy.site`로 열고 스테이징 API를 호출합니다.
- 운영 Nginx는 `datahub.poudy.site` 요청을 Data Hub의 사설 주소로 전달합니다.

### PostgreSQL과 파일 저장

백엔드는 Parameter Store에서 배포 시 받은 설정으로 운영 `poudy_prod` 또는 스테이징
`poudy_staging`에 접속합니다. Data Hub도 환경별 접속 정보로 카탈로그를 반영합니다.
상품 이미지와 비공개 첨부 파일은 S3 `poudy-storage`에 저장합니다.

## 빌드와 배포 흐름

```mermaid
flowchart TB
    dev[개발자 PR / push]
    github[GitHub 저장소<br/>main / dev]
    prci[GitHub CI<br/>Client / Server / Mobile 검사]

    subgraph deploy[GitHub Actions Deploy 워크플로]
        target[배포 대상 결정<br/>dev → staging, main → production]
        beimg[백엔드 이미지 빌드<br/>ECR poudy-backend]
        bedeploy[백엔드 배포<br/>SSM Run Command → deploy.sh]
        feimg[프론트 이미지 빌드<br/>ECR poudy-frontend·poudy-nginx]
        fedeploy[프론트 배포<br/>SSM Run Command → deploy.sh]
        notify[배포 결과 알림<br/>Discord Worker]
    end

    subgraph dbops[분리된 DB 운영]
        dbchange[수동 DB 준비·스키마 변경]
        db[(DB 호스트<br/>PostgreSQL 컨테이너)]
        backup[DB 백업 timer<br/>매일 05:00 KST]
        backups3[(S3 pg_dump 보관)]
    end

    dev --> github --> prci
    github --> target --> beimg --> bedeploy --> feimg --> fedeploy --> notify
    dbchange --> db
    bedeploy -.-> db
    db --> backup --> backups3
```

- `.github/workflows/deploy.yml`이 `dev`는 스테이징, `main`은 운영으로 배포합니다. GitHub OIDC로
  새 AWS 계정의 배포 역할을 받습니다.
- 백엔드 이미지를 먼저 올리고 백엔드를 배포한 뒤 프론트를 빌드합니다. 프론트 prerender가 그 환경의
  API를 부르므로 새 API를 쓰는 변경도 백엔드가 먼저 떠 있어야 빌드됩니다.
- 각 호스트의 `deploy/compose/deploy.sh`는 `.env`의 이미지 태그를 바꾸고 컨테이너를 다시 띄웁니다.
  정상으로 뜨지 않으면 이전 태그로 되돌리고, 백엔드가 실패하면 프론트 단계는 돌지 않습니다.
- DB 설치, 초기 적재, 스키마·검색 SQL 적용, 백업/복구는 배포 워크플로에 들어 있지 않습니다. 앱
  rollback도 DB 변경을 되돌리지 않으므로 DB 변경은 호환 가능한 순서로 별도 운영해야 합니다.
- PR preview는 Vercel에 올리고 `pr-<PR 번호>.preview.poudy.site` 별칭을 붙입니다. Discord Worker는
  별도 Cloudflare Workers 워크플로로 배포합니다.

## 프로세스와 주기 작업

| 위치 | 서비스 / 작업 | 현재 책임 |
| --- | --- | --- |
| 프론트 | `nginx`, `frontend` | HTTPS 요청 처리, API 프록시, Next.js 실행 |
| 백엔드 | `backend` | Spring Boot 실행, DB와 S3 접근, 예약 작업 실행 |
| DB | `postgres`, `poudy-db-backup.timer` | PostgreSQL 실행, 매일 05:00 KST에 S3 백업 |
| Data Hub | `datahub`와 호스트 타이머 | 카탈로그 관리, SQLite 백업과 복원 검증 |
| 모니터링 | Grafana와 수집 서비스 | 지표·로그·트레이스 조회, Discord 경보 |
| Cloudflare | Discord Worker | 배포 결과 전달, 5분마다 Grafana 상태 확인 |

## 운영 문서

- [배포와 Nginx 정책](../../deploy/README.md)
- [PostgreSQL 설정과 백업 확인](../../deploy/postgresql-ec2.md)
- [로그 수집과 모니터링](../../deploy/monitoring/README.md)
