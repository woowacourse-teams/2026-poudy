<p align="center">
  <a href="https://poudy.site/"><img src="docs/readme/logo.png" width="48" alt="파우디 로고"></a>
</p>

<h1 align="center">파우디 (Poudy)</h1>

<p align="center">내 피부에 맞는 화장품, 성분 기준으로 찾아드려요</p>

<p align="center">
  <a href="https://poudy.site/">파우디 서비스 바로가기</a> ·
  <a href="https://poudy.site/about">서비스 소개</a>
</p>

<p align="center">
  <a href="https://poudy.site/">
    <img src="docs/readme/hero-desktop.webp" width="480" alt="파우치에 담은 화장품과 안 맞을 수 있는 성분을 보여 주는 화면">
  </a>
</p>

## 목차

- [파우디 소개](#파우디-소개)
- [주요 기능](#주요-기능)
  - [파우치에서 의심 성분 찾기](#파우치에서-의심-성분-찾기)
  - [나만의 필터로 화장품 찾기](#나만의-필터로-화장품-찾기)
  - [성분이 비슷한 저렴한 제품 찾기](#성분이-비슷한-저렴한-제품-찾기)
  - [유튜버의 추천과 비추천 살펴보기](#유튜버의-추천과-비추천-살펴보기)
- [아키텍처](#아키텍처)
  - [백엔드](#백엔드)
  - [인프라](#인프라)
  - [Data Hub](#data-hub)
- [저장소 구성](#저장소-구성)
- [개발 시작하기](#개발-시작하기)
- [기여하기](#기여하기)
- [팀원](#팀원)

## 파우디 소개

후기가 좋은 화장품도 내 피부에는 맞지 않을 수 있습니다. 파우디에서는 써 본 화장품의 기록을 바탕으로, 새 화장품을 탐색할 때 내 피부에 맞지 않을 수 있는 성분을 피할 수 있습니다. 전성분표를 일일이 대조할 필요 없이 내 피부에 맞는 화장품을 더 쉽게 찾을 수 있습니다.

## 주요 기능

### 파우치에서 의심 성분 찾기

써 본 화장품을 파우치에 담고 피부에 잘 맞았는지 평가합니다. 파우디는 안 맞았던 제품들의 전성분을 비교해 먼저 살펴볼 성분을 보여 주고, 그 성분이 어떤 제품에 들어 있는지도 알려 줍니다.

<img src="docs/readme/shelf-ingredients-narrow.webp" width="280" alt="파우치의 의심 성분 분석 화면">

### 나만의 필터로 화장품 찾기

포함할 성분과 피할 성분, 카테고리와 브랜드, 유수분과 피부 타입을 함께 걸어 제품을 찾습니다. 피하고 싶은 성분을 나만의 필터에 저장해 두면 검색할 때마다 그 성분이 든 제품을 빼고 볼 수 있습니다.

|                                        나만의 필터 끔                                        |                                       나만의 필터 켬                                        |
| :------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------: |
| <img src="docs/readme/toner-search-before.jpg" width="320" alt="나만의 필터를 끈 검색 결과"> | <img src="docs/readme/toner-search-after.jpg" width="320" alt="나만의 필터를 켠 검색 결과"> |

### 성분이 비슷한 저렴한 제품 찾기

잘 쓰던 제품과 전성분 구성이 비슷한 제품을 찾아, 용량이나 묶음 수량이 달라도 mL당 또는 개당 가격으로 비교합니다.

<img src="docs/readme/similar-products-result.jpg" width="320" alt="유사 제품을 단위 가격순으로 정렬한 결과">

### 유튜버의 추천과 비추천 살펴보기

피부과 전문의, 약사 등 참고할 만한 채널이 영상에서 언급한 제품을 추천·장단점·비추천으로 나눠 보여 줍니다. 제품을 언급한 장면으로 바로 이동해 이유를 직접 들을 수 있습니다.

<img src="docs/readme/youtuber-products.jpg" width="320" alt="유튜버 채널의 제품 목록">

이 밖에 제품 상세에서 가격과 성분, 정보 출처를 한 화면에서 보고, 다른 사람의 공개 루틴을 내 루틴으로 가져와 고칠 수 있습니다. [파우디 둘러보기](https://poudy.site/)

## 아키텍처

### 백엔드

Spring Web MVC 기반의 모듈형 모놀리스입니다. 기능별 패키지가 각자의 모델과 규칙을 관리합니다. Controller가 HTTP 요청을 받고, Service가 모듈과 도메인 로직을 연결하며, Repository는 Spring JDBC로 PostgreSQL에 접근해 조회 결과를 도메인 객체로 조립합니다.

| 영역             | 주요 패키지                                        | 역할과 연결                                                                                                     |
| ---------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 카탈로그         | `product`, `ingredient`, `brand`, `category`       | 제품 모듈이 브랜드·카테고리·성분 데이터를 참조해 제품과 구성품을 구성합니다.                                    |
| 검색             | `search`, `searchkeyword`                          | 제품·성분 검색은 공통 검색 규칙을 사용합니다. 검색어 정규화, 후보 매칭과 순위 계산은 PostgreSQL에서 처리합니다. |
| 탐색 콘텐츠      | `curation`, `youtube`                              | 큐레이션과 영상 추천 정보를 서비스 카탈로그의 제품에 연결합니다.                                                |
| 회원과 사용 기록 | `user`, `shelf`, `myfilter`, `wishlist`, `routine` | 회원 프로필과 사용 기록을 각각의 모듈에서 관리하고, 개인화 요청을 처리할 때 제품·성분 데이터와 조합합니다.      |
| 공통 요청 처리   | `security`, `config`, `exception`                  | 인증과 접근 제어, 애플리케이션 설정, 오류 응답을 여러 기능에 공통으로 적용합니다.                               |

- **모듈 간 의존:** 브랜드·카테고리·성분 모듈은 제품 집계 값을 읽는 조회 인터페이스를 정의하고, 제품 모듈이 이를 구현합니다. ArchUnit 테스트가 기능 패키지 사이의 순환 참조와 도메인의 프레임워크 의존을 검사합니다.
- **트랜잭션:** 함께 확정해야 하는 변경은 한 트랜잭션으로 묶습니다. 저장한 데이터로 다시 계산할 수 있는 후속 갱신은 원본 저장과 DB 연결 반환이 끝난 뒤 애플리케이션 이벤트로 별도 트랜잭션에서 처리합니다.

[패키지와 계층 구조](server/ARCHITECTURE.md#package-structure) · [의존 방향과 조회 계약](server/ARCHITECTURE.md#dependency-direction) · [ArchitectureTest](server/src/test/java/com/poudy/ArchitectureTest.java)

### 인프라

![파우디 인프라 구성도. 서비스 요청, AWS 배포, 관측 데이터와 알림의 전달 경로를 보여 줍니다.](docs/deploy/images/infra-architecture.png)

| 구간 | 구성                                                                                                                                                                                                                       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 요청 | 웹과 앱의 HTTPS 요청은 Nginx가 받아 서비스 API는 Spring Boot로, 데이터 팀의 관리 요청은 Data Hub 서버로 보냅니다.                                                                                                          |
| DB   | PostgreSQL은 사설 서브넷의 EC2에 두고 백엔드가 내부 네트워크로 접근합니다. 운영과 스테이징은 DB 서버를 따로 둡니다.                                                                                                        |
| 배포 | 배포 대상 브랜치에 변경이 들어오면 CodePipeline이 CodeBuild와 CodeDeploy를 이어 실행합니다. 백엔드를 교체하기 전에 DB 연결과 실행 조건을, 새 버전을 시작한 뒤에 헬스 체크를 확인합니다.                                    |
| 관측 | 각 서버의 Alloy가 지표와 로그를 Cloudflare Access와 Tunnel을 거쳐 모니터링 서버로 보냅니다. 지표는 Prometheus, 로그는 Loki, 스테이징의 요청 트레이스는 Tempo에 모으고 Grafana에서 함께 조회합니다.                         |
| 알림 | Deploy Collector가 CodeDeploy의 배포 상태와 CloudWatch의 빌드·파이프라인 실패 지표를 읽습니다. 배포 상태와 Grafana 경보는 Cloudflare Workers가 Discord로 보내고, 수집기 하트비트가 끊길 때도 알립니다. CloudWatch 경보는 SNS로 따로 보냅니다. |
| 백업 | PostgreSQL 백업과 Loki 로그를 S3에 보관합니다.                                                                                                                                                                             |

[서비스 요청과 배포 구조](docs/deploy/architecture.md) · [PostgreSQL 운영 구성](deploy/postgresql-ec2.md) · [모니터링과 알림 경로](deploy/monitoring/README.md)

### Data Hub

**Data Hub의 구현과 운영 도구는 별도 비공개 저장소(private repo)에서 관리합니다.** 제품과 성분 데이터를 중앙 SQLite에서 관리하고, 조사 입력과 검증 중인 후보, 서비스에 반영할 릴리스를 구분해 기록합니다.

![Data Hub 구성도. 중앙 API와 SQLite, 운영자 PC의 태그 워커, S3 보관과 서비스 DB 반영 경로를 보여 줍니다.](docs/deploy/images/data-hub-architecture.png)

| 단계          | 구성                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 입력          | FastAPI 관리 화면에서 제품과 이미지를 등록합니다. 태그 조사 전에 성분 ID, 기존 태그 연결, 태그 정의와 판정 규칙을 실행별 입력으로 고정합니다.                              |
| 조사와 판정   | 운영자 PC의 워커가 KCIA, Europe PMC 등에서 근거를 찾아 태그 후보를 만들고, Jev가 각 주장을 근거로 판정합니다. LangGraph가 조사, 초안 작성, 검증 단계를 잇습니다.            |
| 카탈로그 적용 | 관리자가 SQLite를 백업하고 복제본에서 변경을 검증한 뒤 적용합니다. 적용한 변경과 근거를 기록합니다.                                                                        |
| 서비스 반영   | 제품 변경은 릴리스 묶음으로 S3에 보관하고, 대상 PostgreSQL에서 리허설한 뒤 적용합니다. 유사도는 운영 카탈로그의 읽기 전용 스냅샷으로 계산해 스테이징 검증 뒤 운영에 반영합니다. |

[서비스의 유사 제품 조회](server/docs/product/product-similarity.md#조회-계약)

## 저장소 구성

| 디렉터리                                        | 역할                                                  | 주요 기술                                |
| ----------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| [`client`](client/)                             | 웹 화면과 서버 렌더링                                 | TypeScript, Next.js, React, Tailwind CSS |
| [`server`](server/)                             | 제품·성분 검색과 사용 기록 API                        | Java 21, Spring Boot, PostgreSQL         |
| [`mobile`](mobile/)                             | 웹뷰와 iOS·Android의 상품 링크 공유 연동              | Expo, React Native                       |
| [`common`](common/)                             | 서버의 OpenAPI 명세에서 생성한 API 타입과 검증 스키마 | TypeScript, Zod                          |
| [`design-system`](design-system/)               | 웹에서 쓰는 디자인 토큰과 컴포넌트                    | Tailwind CSS, Storybook                  |
| [`deploy`](deploy/)                             | 배포 설정과 모니터링 구성                             | AWS CodeDeploy, Grafana, Prometheus      |
| [`infra/discord-worker`](infra/discord-worker/) | 배포·모니터링 알림을 Discord로 전달                   | Cloudflare Workers                       |

웹과 API 타입, 디자인 시스템은 루트 pnpm 워크스페이스에 있습니다. 모바일과 Discord Worker는 각각 독립된 워크스페이스에서 의존성을 설치합니다.

## 개발 시작하기

저장소를 클론한 뒤 한 번 실행해 Git 훅과 커밋 메시지 템플릿을 등록합니다. Windows에서는 Git Bash로 실행합니다.

```bash
./setup-git.sh
```

개발 환경과 실행 방법은 디렉터리마다 따로 정리했습니다.

| 작업                         | 문서                                               |
| ---------------------------- | -------------------------------------------------- |
| 웹 설치와 실행               | [client/README.md](client/README.md)               |
| 백엔드 실행과 테스트         | [server/README.md](server/README.md)               |
| 모바일 실행과 공유 링크 연동 | [mobile/README.md](mobile/README.md)               |
| 디자인 토큰과 컴포넌트       | [design-system/README.md](design-system/README.md) |
| 배포 설정                    | [deploy/README.md](deploy/README.md)               |

`common/api.zod.ts`는 백엔드의 OpenAPI 명세에서 생성하며, 프론트엔드는 이 파일을 그대로 import합니다. 생성 방법은 [server/README.md](server/README.md#api-타입-생성)에 있습니다.

## 기여하기

[버그 제보](https://github.com/woowacourse-teams/2026-poudy/issues) · [서비스 문의](https://poudy.site/inquiry) · [코드 기여 안내](CONTRIBUTING.md)

## 팀원

<p align="center">
  <a href="https://github.com/inaemin"><img src="docs/team/inaemin.svg" width="140" alt="inaemin (FRONTEND) @inaemin"></a>
  <a href="https://github.com/armd482"><img src="docs/team/armd482.svg" width="140" alt="armd482 (BACKEND) @armd482"></a>
  <a href="https://github.com/gleaming9"><img src="docs/team/gleaming9.svg" width="140" alt="gleaming9 (BACKEND) @gleaming9"></a>
  <a href="https://github.com/Seonwu-K"><img src="docs/team/Seonwu-K.svg" width="140" alt="Seonwu-K (BACKEND) @Seonwu-K"></a>
  <a href="https://github.com/khyej"><img src="docs/team/khyej.svg" width="140" alt="khyej (BACKEND) @khyej"></a>
</p>
