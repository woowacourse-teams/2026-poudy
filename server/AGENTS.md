# Poudy Backend

Poudy는 제조사 공식 전성분을 기준으로 포함·제외 조건에 맞는 화장품을 찾고 상세 근거를 확인하는 서비스다.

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

코드가 곧 문서다. 코드와 글이 같은 동작을 따로 설명하면 곧 어긋나므로, 맥락은 아래 순서로 앞에서부터 표현한다.

1. 이름, 타입, 구조로 드러낸다.
2. 어기면 안 되는 규칙은 테스트로 막는다.
3. 코드로 알 수 없는 경계와 이유는 `ARCHITECTURE.md`에, 데이터 적재와 외부 시스템의 약속은 `docs/product/`에 적는다.
4. 주석은 외부 API나 도구의 제약처럼 앞의 방법으로 드러낼 수 없을 때만 쓴다. 문서에서 뺀 설명을 주석으로 옮기지 않는다.

`ARCHITECTURE.md`는 고치려는 기능의 절만 찾아 읽는다.

## Planning

한 세션에 끝낼 수 있는 작업은 계획 파일을 만들지 않는다. 여러 세션이나 PR에 걸친 작업만
`docs/exec-plans/active/`에 파일 하나를 둔다.

- 다음 세션이 이어받을 수 있게 목표와 완료 조건, 결정과 이유, 실패한 방법, 다음 할 일을 적는다.
- 작업을 멈출 때마다 갱신한다.
- 마지막 PR에서 남길 결정을 `Docs` 기준에 맞는 자리로 옮기고 파일을 삭제한다.
