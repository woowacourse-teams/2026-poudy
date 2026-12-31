import { z } from "zod";

// PR 알림과 그 PR 에서 도는 workflow_run 은 서로 다른 웹훅 이벤트로 따로 도착한다.
// CI 결과를 PR 메시지에 채워 넣으려면 먼저 보낸 메시지의 id 를 기억해 두어야 한다.
export type WorkflowOutcome = {
  readonly name: string;
  readonly conclusion: string | null;
  readonly html_url: string;
};

export type PullRequestMessage = {
  readonly messageId: string;
  // CI 결과를 덧붙여 같은 메시지를 다시 그릴 때 필요한 값이다.
  readonly number: number;
  readonly title_line: string;
  readonly color: number;
  readonly title: string;
  readonly body: string | null;
  readonly html_url: string;
  readonly head_ref: string;
  readonly base_ref: string;
  // 새 커밋이 올라왔는지 판단해 이전 CI 결과를 버리는 데 쓴다.
  readonly head_sha: string;
  // head_sha 의 결과가 처음 도착한 워크플로의 생성 시각이다. 이보다 먼저 만들어진
  // 다른 커밋의 워크플로는 이전 커밋의 것이므로 버린다.
  readonly head_run_created_at?: string | undefined;
  readonly outcomes: readonly WorkflowOutcome[];
};

export const outcomeSchema = z.object({
  name: z.string(),
  conclusion: z.string().nullable(),
  html_url: z.string(),
});

export const messageSchema = z.object({
  messageId: z.string(),
  number: z.number(),
  title_line: z.string(),
  color: z.number(),
  title: z.string(),
  body: z.string().nullable(),
  html_url: z.string(),
  head_ref: z.string(),
  base_ref: z.string(),
  head_sha: z.string(),
  head_run_created_at: z.string().optional(),
  outcomes: z.array(outcomeSchema),
});

// PR 이 닫히면 더 볼 일이 없고, Discord 도 오래된 메시지는 수정할 수 없다.
export const expirationTtlMs = 60 * 60 * 24 * 3 * 1_000;

// 같은 워크플로가 다시 끝나면 이전 결과를 대체한다. 이름 순으로 정렬해 메시지를
// 고칠 때마다 줄 순서가 흔들리지 않게 한다.
export function mergeOutcome(
  outcomes: readonly WorkflowOutcome[],
  outcome: WorkflowOutcome,
): readonly WorkflowOutcome[] {
  const others = outcomes.filter((existing) => existing.name !== outcome.name);

  return [...others, outcome].sort((left, right) => left.name.localeCompare(right.name));
}

// 커밋을 푸시해도 알림이 없으면 쓰지 않으므로, 새 커밋은 그 커밋의 CI 결과가 처음 도착할 때 알게 된다.
// 같은 커밋이면 그대로 두고, 나중에 만들어진 워크플로가 다른 커밋이면 이전 결과를 비우고
// 그 커밋으로 옮긴다. 먼저 만들어진 워크플로가 다른 커밋이면 이전 커밋의 것이므로 버린다.
export function followCommit(
  stored: PullRequestMessage,
  run: { readonly head_sha: string; readonly created_at?: string | undefined },
): PullRequestMessage | undefined {
  if (stored.head_sha === run.head_sha) {
    return stored;
  }

  if (stored.head_run_created_at && run.created_at && run.created_at < stored.head_run_created_at) {
    return undefined;
  }

  return {
    ...stored,
    head_sha: run.head_sha,
    ...(run.created_at ? { head_run_created_at: run.created_at } : {}),
    outcomes: [],
  };
}
