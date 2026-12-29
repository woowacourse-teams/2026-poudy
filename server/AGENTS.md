# Poudy Backend

## Product

Poudy는 제조사 공식 전성분을 기준으로 포함·제외 조건에 맞는 화장품을 찾고 상세 근거를 확인하는 서비스다.
데이터를 해석하거나 화면 문구를 쓸 때 다음을 지킨다.

- 전성분 순서는 함량이나 효능을 뜻하지 않는다.
- 유수분 레벨은 바르고 5분 뒤의 대략적인 사용감이며, 임상 보습 효능이 아니다.
- `없음`은 등록된 공식 전성분에서 찾지 못했다는 뜻이다.

## Commands

`server/`에서 실행한다.

```bash
sh ./scripts/test.sh
sh ./scripts/verify.sh
```

`verify.sh`는 OpenAPI와 TypeScript 생성물을 재생성해 드리프트가 없는지 확인한 뒤 전체
빌드를 실행한다. 생성물이 낡았다면 갱신본을 남기고 실패하므로 생성물을 확인한 뒤 다시
실행한다.

## Rules

- `server/` 밖은 수정하지 않는다. 단, `./gradlew generateApiArtifacts`가 갱신하는
  `common/api.zod.ts`와 `common/api.zod.types.d.ts`는 서버가 소유하는 생성물이므로 예외로 한다.
- 동작을 바꾸면 테스트를 추가한다.
- 완료 전에 `sh ./scripts/verify.sh`를 통과시킨다.
- 실패한 검증을 우회하거나 약화하지 않는다.

## Docs

코드와 문서가 같은 동작을 따로 설명하면 곧 어긋난다. 문서에는 코드로 알 수 없는 것만 적는다.

- `ARCHITECTURE.md`는 고치려는 기능의 절만 찾아 읽는다.
- 한 곳에만 걸린 이유는 코드 옆 주석에, 여러 기능에 걸친 경계와 이유는 `ARCHITECTURE.md`에 적는다.
- 데이터 적재와 외부 시스템의 약속은 `docs/product/`에 적는다.
- 어기면 되돌리기 어려운 규칙은 글로만 두지 않고 테스트로 막는다.
- 실행 계획은 작업하는 동안만 둔다. 끝나면 남길 결정을 옮기고 같은 PR에서 삭제한다.

## Planning

작은 변경은 바로 수행한다. 여러 경계에 걸치거나 설계 결정이 필요한 작업만
`docs/exec-plans/active/`에 계획을 작성한다.
