<p align="center">
  <a href="https://poudy.site/"><img src="client/public/logo.png" width="48" alt="파우디 로고"></a>
</p>

<h1 align="center">파우디 (Poudy)</h1>

<p align="center">내 피부에 맞는 화장품, 성분 기준으로 찾아드려요</p>

<p align="center">
  <a href="https://poudy.site/">파우디 서비스 바로가기</a> ·
  <a href="https://poudy.site/about">서비스 소개</a>
</p>

<p align="center">
  <a href="https://poudy.site/">
    <img src="client/public/images/about/hero-desktop.webp" width="480" alt="파우치에 담은 화장품과 안 맞을 수 있는 성분을 보여 주는 화면">
  </a>
</p>

## 목차

- [파우디 소개](#파우디-소개)
- [주요 기능](#주요-기능)
  - [파우치와 나만의 필터](#파우치와-나만의-필터)
  - [홈에서 탐색 시작하기](#홈에서-탐색-시작하기)
  - [여러 필터로 화장품 찾기](#여러-필터로-화장품-찾기)
  - [제품 상세 페이지](#제품-상세-페이지)
  - [유튜버의 추천과 비추천 살펴보기](#유튜버의-추천과-비추천-살펴보기)
  - [성분이 비슷한 제품 비교하기](#성분이-비슷한-제품-비교하기)
- [파우디 사용하기](#파우디-사용하기)
- [아키텍처](#아키텍처)
  - [백엔드 아키텍처](#백엔드-아키텍처)
  - [인프라 아키텍처](#인프라-아키텍처)
  - [Data Hub 아키텍처](#data-hub-아키텍처)
- [기술 스택과 저장소 구성](#기술-스택과-저장소-구성)
- [기여하기](#기여하기)
- [팀원](#팀원)

## 파우디 소개

후기가 좋은 화장품도 내 피부에는 맞지 않을 수 있습니다. 파우디에서는 써 본 화장품의 기록을 바탕으로, 새 화장품을 탐색할 때 내 피부에 맞지 않을 수 있는 성분을 피할 수 있습니다. 전성분표를 일일이 대조할 필요 없이 내 피부에 맞는 화장품을 더 쉽게 찾을 수 있습니다.

## 주요 기능

### 파우치와 나만의 필터

파우치는 지금 쓰는 화장품과 예전에 써 본 화장품을 모아 피부에 잘 맞았는지 기록하는 곳입니다. 파우디는 안 맞았던 제품들의 전성분을 비교해 먼저 살펴볼 성분을 보여 줍니다. 그중 피하고 싶은 성분을 나만의 필터에 저장하면 다음에 어떤 화장품을 찾든 같은 제외 조건을 적용할 수 있습니다.

1. **써 본 화장품을 파우치에 담습니다.** 제품명으로 찾아 추가한 뒤 피부에 잘 맞았는지 평가합니다. 파우치에 담은 제품과 평가는 본인만 볼 수 있습니다.

   <p>
     <img src="client/public/images/about/shelf-add-narrow.webp" width="220" alt="제품명으로 화장품을 찾아 파우치에 담는 화면">
     <img src="client/public/images/about/shelf-rate-narrow.webp" width="220" alt="써 본 제품에 안 맞았어요를 선택한 화면">
   </p>

2. **의심 성분을 확인합니다.** 안 맞았던 제품을 바탕으로 살펴볼 성분을 찾고, 어떤 제품에 그 성분이 들어 있는지 확인할 수 있습니다.

   <img src="client/public/images/about/shelf-ingredients-narrow.webp" width="280" alt="파우치의 의심 성분 분석 화면">

3. **나만의 필터를 켜고 화장품을 찾습니다.** 피하고 싶은 성분을 저장해 두면 검색할 때마다 다시 고를 필요 없이, 해당 성분이 든 제품을 빼고 볼 수 있습니다.

   |                                        나만의 필터 끔                                        |                                       나만의 필터 켬                                        |
   | :------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------: |
   | <img src="docs/readme/toner-search-before.jpg" width="320" alt="나만의 필터를 끈 검색 결과"> | <img src="docs/readme/toner-search-after.jpg" width="320" alt="나만의 필터를 켠 검색 결과"> |

### 홈에서 탐색 시작하기

홈에서는 인기 검색어로 바로 제품을 찾거나, 주제별 큐레이션을 열어 제품을 둘러볼 수 있습니다. 유튜버 영역에서는 관심 있는 채널과 영상에 나온 제품을 볼 수 있고, 많이 보는 제품은 카테고리별로 살펴볼 수 있습니다. [파우디 홈](https://poudy.site/)

<img src="docs/readme/home.jpg" width="320" alt="파우디 홈 화면">

### 여러 필터로 화장품 찾기

제품명이나 브랜드로 검색한 뒤 여러 필터를 함께 적용할 수 있습니다. 예를 들어 토너 중에서 세라마이드가 들어 있고 건조 알코올은 빠진 제품을 찾은 뒤, 수분감 범위를 좁힐 수 있습니다.

| 필터                         | 고를 수 있는 조건                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 성분                         | 원하는 성분과 피하고 싶은 성분을 각각 지정합니다. 향료/알레르기 성분, 건조 알코올, 설페이트 등은 성분군 단위로 빠르게 제외할 수 있습니다. |
| 카테고리와 브랜드            | 스킨/토너 같은 제품 유형을 고르고, 관심 있는 브랜드로 결과를 좁힙니다.                                                                    |
| 유수분과 피부 타입           | 수분감과 유분감의 범위를 정하고, 건성·지성·복합성·민감성 조건을 고릅니다.                                                                 |
| 제품 특성과 자외선 차단 유형 | 다이소, 워터프루프, 무기자차 등 검색 대상에 제공되는 조건을 고릅니다.                                                                     |

### 제품 상세 페이지

제품 상세에서는 가격과 사용감, 성분을 함께 보고 내 피부에 맞을지 판단할 수 있습니다.

- **제품 정보와 가격** · 용량별 정가와 단위 가격, 수분감과 유분감을 확인하고 관심 있는 제품을 비교함이나 파우치에 담을 수 있습니다.
- **피부 고민과 성분** · 파우치 기록을 바탕으로 이 제품에 안 맞을 수 있는 성분이 있는지 확인합니다. 피부 고민별 관련 성분과 주의 성분도 살펴볼 수 있습니다. **전체 성분**을 열면 브랜드가 공개한 순서대로 성분을 볼 수 있고, 성분명을 누르면 배합 목적과 참고자료로 이어집니다.
- **비슷한 제품과 사용 사례** · 전성분 구성이 비슷한 제품과 가격 차이를 보여 줍니다. 관련 자료가 있는 제품에는 유튜버가 제품을 언급한 영상과 이 제품이 들어간 공개 루틴도 표시합니다.
- **정보 출처** · 정보의 출처와 업데이트 날짜를 확인하고, 수정이 필요한 내용을 제안할 수 있습니다.

[제품 상세 예시 보기](https://poudy.site/products/295)

<a href="docs/readme/toner-product-detail.jpg"><img src="docs/readme/toner-product-detail.jpg" width="380" alt="파우디 제품 상세 페이지 전체 화면"></a>

### 유튜버의 추천과 비추천 살펴보기

피부과 전문의, 약사, 피부 트러블을 전문으로 다루는 유튜버 등 제품을 고를 때 참고할 만한 채널을 모았습니다. 영상에 나온 제품을 **추천·장단점·비추천** 등으로 구분해, 어떤 제품을 권했고 어떤 점을 아쉬워했는지 살펴볼 수 있습니다.

채널에서 소개한 제품을 카테고리별로 찾아보고, 영상에서 제품을 언급한 시점으로 바로 이동해 추천하거나 아쉬워한 이유를 직접 들을 수 있습니다. 제품 상세에서도 해당 장면을 열 수 있습니다. [유튜버 둘러보기](https://poudy.site/youtubers)

|                                     채널의 제품 탭                                      |                                    채널의 영상 탭                                     |
| :-------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------: |
| <img src="docs/readme/youtuber-products.jpg" width="320" alt="유튜버 채널의 제품 목록"> | <img src="docs/readme/youtuber-videos.jpg" width="320" alt="유튜버 채널의 영상 목록"> |

### 성분이 비슷한 제품 비교하기

잘 쓰던 화장품의 가격이 부담스럽다면, 성분 구성이 비슷한 제품 중에서 더 저렴한 대안을 찾을 수 있습니다. 유사 제품을 **저렴한 순**으로 정렬하고, 용량이나 묶음 수량이 달라도 mL당 또는 개당 가격으로 기준 제품과 비교할 수 있습니다. [유사템 비교 화면](https://poudy.site/similar-products/8?sort=UNIT_PRICE_ASC)

<img src="docs/readme/similar-products-result.jpg" width="320" alt="유사 제품을 단위 가격순으로 정렬한 결과">

## 파우디 사용하기

파우치에 제품을 담거나 나만의 필터와 루틴을 만들려면 로그인합니다. 제품 검색과 성분 확인은 로그인 없이도 이용할 수 있습니다.

| 하고 싶은 일                               | 시작할 곳                                          |
| ------------------------------------------ | -------------------------------------------------- |
| 써 본 화장품을 기록하고 의심 성분 살펴보기 | [내 파우치](https://poudy.site/pouch)              |
| 포함할 성분과 제외할 성분으로 제품 고르기  | [성분 검색](https://poudy.site/search/ingredients) |
| 제품명이나 브랜드로 찾아 전성분 확인하기   | [제품 검색](https://poudy.site/search/products)    |
| 잘 맞았던 제품과 성분이 비슷한 후보 찾기   | [유사템 찾기](https://poudy.site/similar-products) |
| 나와 비슷한 피부 타입의 루틴 찾아보기      | [루틴](https://poudy.site/routines)                |

### 나와 비슷한 피부 타입의 루틴 둘러보기

공개 루틴 피드에서는 작성자의 피부 타입을 보고 나와 비슷한 사람이 아침저녁에 어떤 화장품을 어떤 순서로 바르는지 참고할 수 있습니다. 마음에 드는 루틴에는 좋아요를 누르고, 궁금한 점은 댓글로 물어볼 수 있습니다.

따라 해 보고 싶은 루틴은 바로 내 루틴으로 가져올 수 있습니다. 가져온 뒤에는 쓰는 제품이나 바르는 순서를 내 피부에 맞게 바꿀 수 있습니다.

## 아키텍처

### 백엔드 아키텍처

Spring Web MVC 기반의 모듈형 모놀리스입니다. 하나의 애플리케이션 안에서 기능별 패키지가 각자의 모델과 규칙을 관리합니다. Controller가 HTTP 요청을 받고, Service가 필요한 모듈과 도메인 로직을 연결합니다. Repository는 Spring JDBC로 PostgreSQL에 접근하고 조회 결과를 도메인 객체로 조립합니다. [백엔드 패키지와 계층 구조](server/ARCHITECTURE.md#package-structure)

| 영역             | 주요 패키지                                        | 역할과 연결                                                                                                     |
| ---------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 카탈로그         | `product`, `ingredient`, `brand`, `category`       | 제품 모듈이 브랜드·카테고리·성분 데이터를 참조해 제품과 구성품을 구성합니다.                                    |
| 검색             | `search`, `searchkeyword`                          | 제품·성분 검색은 공통 검색 규칙을 사용합니다. 검색어 정규화, 후보 매칭과 순위 계산은 PostgreSQL에서 처리합니다. |
| 탐색 콘텐츠      | `curation`, `youtube`                              | 큐레이션과 영상 추천 정보를 서비스 카탈로그의 제품에 연결합니다.                                                |
| 회원과 사용 기록 | `user`, `shelf`, `myfilter`, `wishlist`, `routine` | 회원 프로필과 사용 기록을 각각의 모듈에서 관리하고, 개인화 요청을 처리할 때 제품·성분 데이터와 조합합니다.      |
| 공통 요청 처리   | `security`, `config`, `exception`                  | 인증과 접근 제어, 애플리케이션 설정, 오류 응답을 여러 기능에 공통으로 적용합니다.                               |

#### 모듈 간 의존성과 트랜잭션

브랜드·카테고리·성분 모듈이 제품 집계 값을 읽을 때는 각 모듈이 조회 인터페이스를 정의하고 제품 모듈이 구현합니다. 제품 모듈이 카탈로그 데이터를 참조하는 방향과 집계 인터페이스를 참조하는 방향이 같아서 모듈 간 순환 의존을 피할 수 있습니다. ArchUnit 테스트로 기능 패키지 사이의 순환 참조와 도메인의 프레임워크 의존을 검사합니다. [의존 방향과 조회 계약](server/ARCHITECTURE.md#dependency-direction) · [ArchitectureTest](server/src/test/java/com/poudy/ArchitectureTest.java)

함께 확정해야 하는 변경은 한 트랜잭션으로 묶습니다. 저장한 데이터로 다시 계산할 수 있는 후속 갱신은 애플리케이션 이벤트로 연결하는 경로가 있습니다. 이때 원본 저장을 끝내고 DB 연결을 풀에 반환한 뒤 별도 트랜잭션을 엽니다. 갱신이 실패해도 원본은 보존하고, 요청이 몰려도 각 요청의 저장과 갱신이 연결을 차례로 사용합니다. [트랜잭션 설계 사례](https://github.com/woowacourse-teams/2026-poudy/blob/7243202f3d3a1c949b08297f40ad57b39d613a32/server/ARCHITECTURE.md#shelf)

### 인프라 아키텍처

![파우디 인프라 구성도. 서비스 요청, AWS 배포, 관측 데이터와 알림의 전달 경로를 보여 줍니다.](docs/deploy/images/infra-architecture.png)

#### 공개 요청과 내부 데이터 경로

웹과 앱의 HTTPS 요청은 Nginx에 도착합니다. Nginx는 서비스 API 요청을 Spring Boot로, 데이터 팀의 관리 요청을 별도 Data Hub 서버로 보냅니다. 사용자 트래픽과 관리 작업의 실행 환경을 분리해 각각의 접근 정책과 작업 부하를 따로 관리할 수 있습니다. [서비스 요청과 배포 구조](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/docs/deploy/architecture.md)

서비스 DB인 PostgreSQL은 사설 서브넷에 두고 백엔드에서 내부 네트워크로 접근합니다. 운영과 스테이징은 PostgreSQL 서버도 따로 둬 스테이징 부하 시험이 운영 DB의 자원을 점유하는 일을 막습니다. [PostgreSQL 운영 구성](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/deploy/postgresql-ec2.md#현재-구성)

#### 배포 전후 검증

GitHub의 배포 대상 브랜치에 변경이 들어오면 CodePipeline이 CodeBuild와 CodeDeploy를 이어 실행합니다. CodeBuild는 배포할 산출물을 만들고, CodeDeploy는 환경에 맞는 EC2에 설치합니다. DB가 준비되지 않았을 때 기존 서버가 계속 요청을 처리할 수 있도록, 백엔드를 교체하기 전에 DB 연결과 새 버전의 실행에 필요한 조건을 확인합니다. 새 버전을 시작한 뒤에는 헬스 체크로 요청을 받을 수 있는지 검증합니다. [백엔드 배포 흐름](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/docs/deploy/architecture.md#빌드와-배포-흐름)

#### 관측 데이터 수집과 외부 알림

서버에 설치한 Alloy가 지표와 로그를 모아 Cloudflare Access와 Tunnel을 통해 별도 모니터링 서버로 보냅니다. DB 호스트에서도 수집 데이터를 밖으로 전송하므로 중앙 수집기가 DB에 직접 접근할 필요가 없습니다. 지표는 Prometheus, 로그는 Loki, 스테이징의 요청 트레이스는 Tempo에 모입니다. Grafana에서 이 데이터를 함께 조회해 서비스 상태 변화와 오류의 원인을 살펴볼 수 있습니다. [모니터링과 수집 경로](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/deploy/monitoring/README.md)

같은 모니터링 서버의 Deploy Collector는 CodeDeploy에서 배포 진행 상태를, CloudWatch에서 빌드와 파이프라인 실패 지표를 읽습니다. 배포 상태와 Grafana 경보는 Cloudflare Workers가 Discord로 전달합니다. Worker는 수집기의 하트비트도 외부에서 확인합니다. 모니터링 서버나 수집 경로에 문제가 생겨 하트비트가 끊기면 Worker가 알립니다. CloudWatch 자체 경보는 SNS로 전달하는 경로를 따로 둡니다. [배포 수집과 알림 경로](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/deploy/monitoring/README.md#알림-경로)

PostgreSQL 백업과 Loki 로그는 S3에 보관합니다. 각 서버의 디스크와 별도로 복구에 필요한 파일과 장애를 조사할 기록을 남깁니다. [PostgreSQL 백업 구성](https://github.com/woowacourse-teams/2026-poudy/blob/23582ea3b38c5ac61073236d78e39b13e595bd9c/deploy/postgresql-ec2.md#백업-구성과-파일-위치)

### Data Hub 아키텍처

**Data Hub의 구현과 운영 도구는 별도 비공개 저장소(private repo)에서 관리합니다.** 제품과 성분 데이터를 중앙 SQLite에서 관리합니다. 조사에 쓴 입력, 검증 중인 후보, 서비스에 반영할 릴리스를 구분해 어떤 근거로 데이터가 바뀌었는지 추적할 수 있습니다.

![Data Hub 구성도. 중앙 API와 SQLite, 운영자 PC의 태그 워커, S3 보관과 서비스 DB 반영 경로를 보여 줍니다.](docs/deploy/images/data-hub-architecture.png)

#### 조사 입력과 태그 후보

데이터 팀은 FastAPI 관리 화면에서 제품과 이미지를 등록합니다. 태그 조사에 앞서 중앙 카탈로그의 성분 ID, 기존 태그 연결, 태그 정의와 판정 규칙을 실행별 입력으로 고정합니다. 운영자 PC의 워커는 이 입력으로 성분을 식별하고 KCIA와 Europe PMC 등에서 근거를 찾습니다. 초안에는 태그 후보와 그 후보를 뒷받침하는 자료를 함께 연결합니다.

#### 근거 판정과 검토

태그 초안의 각 주장에 대해 **Jev**가 연결된 근거를 읽고 지지·반박·근거 부족 등을 판정합니다. 코드에서는 성분 ID, 등록된 태그 코드, 근거 참조와 결과 형식을 별도로 검사합니다. 근거가 주장을 뒷받침하는지와 결과가 카탈로그 규칙에 맞는지를 각각 확인하고, 판단이 끝나지 않은 후보는 보류 사유와 함께 남깁니다.

그림의 **LangGraph**는 큐 기반 태그 검토 워커에서 조사, 초안 작성, 검증을 연결합니다. 판정에 따라 재조사나 수정으로 돌아가고, 사람이 판단해야 할 때는 작업을 멈춘 뒤 체크포인트에서 이어서 검토합니다. 현재 중앙 카탈로그의 고정 입력으로 새 작업을 실행하는 배치 경로에서는 조사·작성·Jev 판정 결과를 실행별로 기록해 검토에 사용합니다.

#### 카탈로그 적용과 서비스 릴리스

워커는 결과를 제출하고, 중앙 카탈로그에 쓰는 작업은 관리자가 실행합니다. 적용할 때는 SQLite를 백업하고 복제본에서 먼저 변경을 검증합니다. 입력이 현재 카탈로그와 일치하는지 확인한 뒤, 검증을 통과한 변경과 근거를 기록합니다. 작업 결과와 변경 이력이 남아 어떤 판단이 카탈로그에 반영됐는지 확인할 수 있습니다.

서비스에 전달할 제품 변경은 릴리스 묶음으로 고정합니다. 허브는 S3에 보관한 파일을 다시 읽어 해시를 대조합니다. 관리자가 대상 PostgreSQL을 선택하면 리허설에서 실제 쓰기와 제약 검사를 수행한 뒤 롤백합니다. 대상 DB가 변경을 받아들일 수 있는지 확인한 뒤 환경별 권한으로 적용하고, 어떤 릴리스가 어느 환경에 반영됐는지 기록합니다.

유사도만 갱신할 때는 현재 운영 PostgreSQL의 구성품·전성분·태그를 읽기 전용 스냅샷으로 고정해 계산합니다. 이를 통해 서비스에 공개된 카탈로그를 기준으로 추천 결과를 만들 수 있습니다. 오래 걸리는 계산과 반영은 백그라운드 작업으로 요청하고 진행 상태를 따로 조회할 수 있습니다. 적용 시 입력이 그대로인지 다시 대조하고, 같은 결과 묶음이 스테이징에서 반영과 사후 검증을 마친 뒤 운영에 적용합니다. Spring Boot는 이렇게 저장된 유사도 결과를 조회합니다. [서비스의 유사 제품 조회](server/docs/product/product-similarity.md#조회-계약)

## 기술 스택과 저장소 구성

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
